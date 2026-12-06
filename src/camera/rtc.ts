import type { RtcCandidate, RtcSignal } from '../../shared/protocol'
import { debugPeer } from './debug'
import {
  CONNECT_TIMEOUT_MS, DISCONNECT_GRACE_MS, IDLE_RETRY_POLITE_MS, PARTNER_GRACE_MS, POLITE_DELAY_MS, RETRY_AFTER_MS, UNANSWERED_MS, iceConfig, isPolite, isStale, liveRemote,
  nextLink, peerState, pickTransceiver, sdpSession, type Link, type LinkEvent, type MediaKind, type SeatRole,
} from './rtcLogic'

const KINDS: readonly MediaKind[] = ['audio', 'video']

/** Development only: the largest description seen so far, to keep an eye on the room's size cap for signals. */
let largestSdp = 0
function noteSdp(sdp: string, way: 'sent' | 'received'): void {
  if (!import.meta.env.DEV || sdp.length <= largestSdp) return
  largestSdp = sdp.length
  console.debug(`[rtc] largest SDP so far: ${sdp.length} chars (${way})`)
}

function toCandidate(c: RTCIceCandidate): RtcCandidate {
  const out: RtcCandidate = { candidate: c.candidate }
  if (c.sdpMid !== null) out.sdpMid = c.sdpMid
  if (c.sdpMLineIndex !== null) out.sdpMLineIndex = c.sdpMLineIndex
  if (c.usernameFragment) out.usernameFragment = c.usernameFragment
  return out
}

/**
 * One RTCPeerConnection, negotiated with the "perfect negotiation" pattern: either side may offer at
 * any time (a camera turned on or off is a renegotiation), and when both offer at once the polite one
 * gives way. Everything it does is queued, so a candidate is never added before its description.
 */
export class Peer {
  readonly pc: RTCPeerConnection
  /** The `o=` session of the other side's connection, once heard: a different one means they started over. */
  remoteSession: string | null = null

  private readonly polite: boolean
  private readonly say: (s: RtcSignal) => void
  private local: MediaStream | null = null
  private makingOffer = false
  private closed = false
  private chain: Promise<unknown> = Promise.resolve()
  private readonly maxBitrate: number | undefined

  constructor(o: { polite: boolean; send(s: RtcSignal): void; config: RTCConfiguration; onChange(): void; maxBitrate?: number }) {
    this.polite = o.polite
    this.say = o.send
    this.maxBitrate = o.maxBitrate
    const pc = new RTCPeerConnection(o.config)
    debugPeer(pc)
    this.pc = pc
    pc.onnegotiationneeded = () => void this.offer()
    pc.onicecandidate = (e) => {
      if (!this.closed && e.candidate && e.candidate.candidate) this.say({ kind: 'ice', candidate: toCandidate(e.candidate) })
    }
    pc.onconnectionstatechange = o.onChange
    pc.oniceconnectionstatechange = o.onChange
    pc.ontrack = (e) => {
      // A receiver track is muted until media arrives and again when the other side stops sending.
      e.track.addEventListener('mute', o.onChange)
      e.track.addEventListener('unmute', o.onChange)
      e.track.addEventListener('ended', o.onChange)
      o.onChange()
    }
    // A direction change shows up in the transceivers only once negotiated: look again when it is.
    // A sender's encodings may only be set for sure once negotiated, too: cap the picture then.
    pc.onsignalingstatechange = () => {
      if (pc.signalingState === 'stable') void this.cap()
      o.onChange()
    }
  }

  /** What this side sends: the tracks of `stream`, or nothing. Reuses the transceivers it already has. */
  setLocal(stream: MediaStream | null): Promise<void> {
    this.local = stream
    return this.queue(() => this.attach())
  }

  /** What this side will send, attached only when it answers an offer (a connection made to answer one). */
  prime(stream: MediaStream | null): void {
    this.local = stream
  }

  /**
   * A signal from the other side. Resolves to 'stale' when it belongs to a session this connection is
   * not part of, or when this connection is better replaced by a fresh one to answer it.
   */
  receive(sig: RtcSignal): Promise<'ok' | 'stale'> {
    return this.queue(() => this.handle(sig)).then((r) => r ?? 'ok')
  }

  /** New candidates on both sides (the network may have changed under a reconnected socket). */
  restartIce(): void {
    if (!this.closed) this.pc.restartIce()
  }

  remote(kind: MediaKind): MediaStreamTrack | null {
    return this.closed ? null : liveRemote(this.pc.getTransceivers(), kind)
  }

  state(): ReturnType<typeof peerState> {
    return this.closed ? 'closed' : peerState(this.pc)
  }

  /** Not a single connectivity check yet: the two sides never got as far as trying each other's addresses. */
  iceIdle(): boolean {
    return this.closed || this.pc.iceConnectionState === 'new'
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    const pc = this.pc
    pc.onnegotiationneeded = pc.onicecandidate = pc.onconnectionstatechange = pc.oniceconnectionstatechange = null
    pc.ontrack = pc.onsignalingstatechange = null
    try {
      pc.close()
    } catch {
      /* already closed */
    }
  }

  // --- internals ---

  private queue<T>(op: () => Promise<T>): Promise<T | undefined> {
    const run = this.chain.then(() => (this.closed ? undefined : op()))
    this.chain = run.catch(() => undefined)
    return run.catch(() => undefined)
  }

  private async offer(): Promise<void> {
    if (this.closed) return
    try {
      this.makingOffer = true
      await this.pc.setLocalDescription()
      const d = this.pc.localDescription
      // Only an offer still standing: if the other side's offer came in meanwhile (and this one was
      // rolled back for it), the answer to theirs is sent where it is made.
      if (this.closed || !d || d.type !== 'offer' || this.pc.signalingState !== 'have-local-offer') return
      noteSdp(d.sdp, 'sent')
      this.say({ kind: 'offer', sdp: d.sdp })
    } catch {
      /* overtaken by the other side's offer; negotiation goes on from there */
    } finally {
      this.makingOffer = false
    }
  }

  private async handle(sig: RtcSignal): Promise<'ok' | 'stale'> {
    if (sig.kind === 'ice') {
      try {
        await this.pc.addIceCandidate(sig.candidate)
      } catch {
        /* for an offer we ignored, or for an earlier session */
      }
      return 'ok'
    }
    if (sig.kind === 'bye') return 'ok'
    noteSdp(sig.sdp, 'received')
    const session = sdpSession(sig.sdp)
    if (isStale(this.remoteSession, session)) return 'stale'
    if (sig.kind === 'offer') {
      // Signals are handled one at a time, so nothing of this side's is half applied here.
      const ready = !this.makingOffer && this.pc.signalingState === 'stable'
      // Both offered at once: the impolite side keeps its own offer and waits for the answer to it.
      if (!ready && !this.polite) return 'ok'
      // The polite side gives way. A connection never negotiated yet is simply replaced by a fresh one
      // that answers: in Chrome, rolling back a first offer still being made can leave the connection
      // without a single local candidate, and the call would never start. Within a call, it rolls back.
      if (!ready && this.remoteSession === null) return 'stale'
    } else if (this.pc.signalingState !== 'have-local-offer') {
      return 'ok' // an answer to nothing asked
    }
    await this.pc.setRemoteDescription({ type: sig.kind, sdp: sig.sdp })
    if (session) this.remoteSession = session
    if (sig.kind === 'offer') {
      // Send on the sections the offer just opened, in this very answer.
      await this.attach()
      await this.pc.setLocalDescription()
      const d = this.pc.localDescription
      if (!this.closed && d) {
        noteSdp(d.sdp, 'sent')
        this.say({ kind: 'answer', sdp: d.sdp })
      }
    }
    return 'ok'
  }

  private async attach(): Promise<void> {
    const stream = this.local
    for (const kind of KINDS) {
      if (this.closed) return
      const track = stream?.getTracks().find((t) => t.kind === kind && t.readyState === 'live') ?? null
      const tx = pickTransceiver(this.pc.getTransceivers(), kind)
      if (track && stream) {
        if (!tx) {
          // addTrack, not addTransceiver: if the other side's offer crosses this one, the browser pairs them up.
          this.pc.addTrack(track, stream)
          continue
        }
        if (tx.sender.track !== track) await tx.sender.replaceTrack(track)
        tx.sender.setStreams?.(stream)
        if (tx.direction === 'recvonly' || tx.direction === 'inactive') tx.direction = 'sendrecv'
      } else if (tx) {
        if (tx.sender.track) await tx.sender.replaceTrack(null)
        // Say so in the description, so the other side sees the picture stop rather than freeze.
        if (tx.direction === 'sendrecv') tx.direction = 'recvonly'
        else if (tx.direction === 'sendonly') tx.direction = 'inactive'
      }
    }
    await this.cap()
  }

  /** The bitrate cap on this side's picture (a low-tier phone), where the browser lets it be set. */
  private async cap(): Promise<void> {
    const max = this.maxBitrate
    if (!max || this.closed) return
    for (const sender of this.pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue
      try {
        const p = sender.getParameters()
        if (!p.encodings?.length || p.encodings[0].maxBitrate === max) continue
        p.encodings[0].maxBitrate = max
        await sender.setParameters(p)
      } catch {
        /* not settable yet (before negotiation, in some browsers): tried again once it settles */
      }
    }
  }
}

export interface CallView {
  link: Link
  /** The other side's picture and voice, while they send them and media arrives. */
  video: MediaStreamTrack | null
  audio: MediaStreamTrack | null
  /** Asking for a while (UNANSWERED_MS) and not a single answer from the other side. */
  unanswered: boolean
}

/**
 * The live call between the two seat holders: when to have a peer connection, what to do with each
 * signal, and when to give up on device to device and let the flipbook through the server take over.
 * A connection is made once both are here and at least one has turned the camera and mic on; it goes
 * when the other one leaves or this side does (`close`, which says bye).
 */
export class CallLink {
  private readonly polite: boolean
  private readonly send: (s: RtcSignal) => void
  private readonly config: RTCConfiguration
  private readonly onView: (v: CallView) => void
  private peer: Peer | null = null
  private here = false
  private local: MediaStream | null = null
  private link: Link = 'idle'
  private retries = 0
  private ended = false
  private startTimer: ReturnType<typeof setTimeout> | undefined
  private connectTimer: ReturnType<typeof setTimeout> | undefined
  private graceTimer: ReturnType<typeof setTimeout> | undefined
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  /** The partner's seat is empty: the call is hung up when this goes off, unless they came back. */
  private leaveTimer: ReturnType<typeof setTimeout> | undefined
  /**
   * When the partner's side last said anything about the call, and when the current attempt to connect
   * began. A partner silent through a whole attempt has no call listening (a page with no call, such as
   * a revisit after the reveal): it gets no flipbook, since nobody would show it.
   */
  private heardAt = -Infinity
  private attemptAt = 0
  private last: CallView = { link: 'idle', video: null, audio: null, unanswered: false }
  /** Since when this side has been asking without a word back; null while it is not, or once heard. */
  private silentSince: number | null = null
  private silentTimer: ReturnType<typeof setTimeout> | undefined
  private unanswered = false
  private readonly maxBitrate: number | undefined
  /** The other side's candidates since its last offer: a connection made fresh to answer that offer gets them too. */
  private sinceOffer: RtcSignal[] = []

  constructor(o: { role: SeatRole; send(s: RtcSignal): void; blocked?: boolean; maxBitrate?: number; onView(v: CallView): void }) {
    this.polite = isPolite(o.role)
    this.send = o.send
    this.config = iceConfig(!!o.blocked)
    this.maxBitrate = o.maxBitrate
    this.onView = o.onView
  }

  /** Whether the other seat holder is here (a person, not the elf), and what this side sends. */
  update(o: { here: boolean; local: MediaStream | null }): void {
    if (this.ended) return
    this.here = o.here
    this.local = o.local
    if (!o.here) {
      if (this.peer) {
        // Their seat emptied because their socket dropped, which says little about the call: it runs
        // device to device. Hang up only if they stay away (nothing to say goodbye to then).
        void this.peer.setLocal(o.local)
        this.leaveTimer ??= setTimeout(() => {
          this.leaveTimer = undefined
          if (!this.here) this.drop()
        }, PARTNER_GRACE_MS)
        this.emit()
      } else {
        this.drop()
      }
      return
    }
    clearTimeout(this.leaveTimer)
    this.leaveTimer = undefined
    if (this.peer) void this.peer.setLocal(o.local)
    else if (o.local) this.openSoon(this.polite ? POLITE_DELAY_MS : 0)
    this.emit()
  }

  signal(sig: RtcSignal): void {
    if (this.ended) return
    if (sig.kind === 'bye') {
      // The other side closed its connection; if it was only starting over, it will offer again.
      this.drop()
      if (this.here && this.local) this.openSoon(this.polite ? POLITE_DELAY_MS * 2 : POLITE_DELAY_MS)
      return
    }
    if (sig.kind === 'offer') this.sinceOffer = []
    else if (sig.kind === 'ice' && this.sinceOffer.length < 100) this.sinceOffer.push(sig)
    // An offer means they are here, even if the room's word on it has not reached the page yet.
    if (sig.kind === 'offer' && !this.peer) this.open(true)
    this.heardAt = Date.now() // after any connection it opened: it counts within that attempt
    this.hushClock()
    const peer = this.peer
    if (!peer) return
    void peer.receive(sig).then((r) => {
      if (r !== 'stale' || this.peer !== peer || this.ended) return
      if (sig.kind === 'offer') {
        // They started a new connection (or this one gives way to theirs): answer it from a fresh one,
        // with the candidates that came after it while the old one was still listening.
        const fresh = this.open(true)
        this.heardAt = Date.now()
        void fresh.receive(sig)
        for (const c of this.sinceOffer) void fresh.receive(c)
      } else {
        this.startOver()
      }
    })
  }

  /** The room's socket came back: if the network changed under the call, new candidates bring it back. */
  reconnected(): void {
    if (!this.ended && this.peer) this.peer.restartIce()
  }

  /** This side is leaving: tell the other one, and let everything go. */
  close(): void {
    if (this.ended) return
    if (this.peer) this.send({ kind: 'bye' })
    this.drop()
    this.ended = true
    clearTimeout(this.retryTimer)
    clearTimeout(this.silentTimer)
  }

  // --- internals ---

  private openSoon(ms: number): void {
    if (this.peer || this.startTimer) return
    this.startTimer = setTimeout(() => {
      this.startTimer = undefined
      if (!this.peer && this.here && this.local && !this.ended) this.open()
    }, ms)
  }

  /** A fresh connection. `answering`: made to answer an offer, so it attaches this side's tracks in the answer, and offers nothing first. */
  private open(answering = false): Peer {
    clearTimeout(this.startTimer)
    this.startTimer = undefined
    this.peer?.close()
    const peer: Peer = new Peer({ polite: this.polite, send: this.send, config: this.config, maxBitrate: this.maxBitrate, onChange: () => this.onPeer(peer) })
    this.peer = peer
    if (answering) peer.prime(this.local)
    else void peer.setLocal(this.local)
    this.move('start')
    this.armConnect()
    this.emit()
    return peer
  }

  /** This side's connection is not the one the other side has: begin a fresh one. */
  private startOver(): void {
    if (this.local) {
      this.open() // offers with this side's tracks
    } else {
      // Nothing to offer from here: ask them (they have the camera on) to start again.
      this.drop()
      this.send({ kind: 'bye' })
    }
  }

  private drop(): void {
    clearTimeout(this.startTimer)
    clearTimeout(this.connectTimer)
    clearTimeout(this.graceTimer)
    clearTimeout(this.leaveTimer)
    this.startTimer = this.connectTimer = this.graceTimer = this.leaveTimer = undefined
    this.peer?.close()
    this.peer = null
    if (!this.here) {
      clearTimeout(this.retryTimer)
      this.retryTimer = undefined
      this.retries = 0
      this.hushClock()
      this.move('closed')
    }
    this.emit()
  }

  /** One deadline per attempt to connect: a fresh connection made meanwhile (a retry, the other side's restart) does not push it back. */
  private armConnect(): void {
    if (this.connectTimer) return
    this.attemptAt = Date.now()
    // The silence clock runs from the first attempt the other side has not answered, across retries.
    if (this.silentSince === null && this.heardAt < this.attemptAt) {
      this.silentSince = this.attemptAt
      this.silentTimer = setTimeout(() => {
        this.silentTimer = undefined
        if (this.ended || this.link === 'p2p' || this.silentSince === null || this.heardAt >= this.silentSince) return
        this.unanswered = true
        this.emit()
      }, UNANSWERED_MS)
    }
    this.connectTimer = setTimeout(() => {
      this.connectTimer = undefined
      if (this.link === 'p2p') return
      // Not a word from their side all attempt: no call is listening there, so no flipbook either.
      if (this.heardAt >= this.attemptAt) this.move('timeout')
      // Not even tried: a signal went missing, not a firewall in the way, so both sides may start
      // over at once (the giver first). Tried and failed: only the giver tries again, later.
      if (this.peer?.iceIdle() ?? true) this.scheduleRetry(this.polite ? IDLE_RETRY_POLITE_MS : 0, true)
      else if (!this.polite) this.scheduleRetry(RETRY_AFTER_MS[Math.min(this.retries, RETRY_AFTER_MS.length - 1)])
      this.emit()
    }, CONNECT_TIMEOUT_MS)
  }

  /** On the flipbook, a fresh device-to-device call is tried a couple of times (a race, not a firewall, may have stopped it). */
  private scheduleRetry(ms: number, onlyIfIdle = false): void {
    if (this.retryTimer || this.retries >= RETRY_AFTER_MS.length) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      if (this.ended || !this.here || this.link === 'p2p') return
      // The other side's fresh start got here first and is under way: leave it be.
      if (onlyIfIdle && this.peer && !this.peer.iceIdle()) return
      this.retries++
      this.startOver()
    }, ms)
  }

  private onPeer(peer: Peer): void {
    if (peer !== this.peer || this.ended) return
    const st = peer.state()
    if (st === 'connected') {
      clearTimeout(this.connectTimer)
      clearTimeout(this.graceTimer)
      this.connectTimer = this.graceTimer = undefined
      clearTimeout(this.retryTimer)
      this.retryTimer = undefined
      this.retries = 0
      this.move('connected')
    } else if (st === 'disconnected' && this.link === 'p2p' && !this.graceTimer) {
      this.graceTimer = setTimeout(() => {
        this.graceTimer = undefined
        if (this.peer !== peer || peer.state() === 'connected') return
        peer.restartIce()
        this.move('lost')
        this.armConnect()
        this.emit()
      }, DISCONNECT_GRACE_MS)
    } else if (st === 'failed' && this.link === 'p2p') {
      peer.restartIce()
      this.move('lost')
      this.armConnect()
    }
    this.emit()
  }

  /** They said something: the silence clock stops (it starts again with the next unanswered attempt). */
  private hushClock(): void {
    clearTimeout(this.silentTimer)
    this.silentTimer = undefined
    this.silentSince = null
    if (this.unanswered) {
      this.unanswered = false
      this.emit()
    }
  }

  private move(e: LinkEvent): void {
    this.link = nextLink(this.link, e)
  }

  private emit(): void {
    // Picture and voice only while connected device to device: before that a negotiated track carries
    // nothing, and on the flipbook the frames come through the room instead.
    const up = this.link === 'p2p' && this.peer !== null
    const v: CallView = {
      link: this.link,
      video: up ? this.peer!.remote('video') : null,
      audio: up ? this.peer!.remote('audio') : null,
      unanswered: this.unanswered && this.link !== 'p2p',
    }
    if (v.link === this.last.link && v.video === this.last.video && v.audio === this.last.audio && v.unanswered === this.last.unanswered) return
    this.last = v
    this.onView(v)
  }
}
