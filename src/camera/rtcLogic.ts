/**
 * The decisions behind the live call, kept apart from the browser so they can be tested: who gives way
 * when both sides offer at once, how a peer connection from an earlier visit is recognised, which
 * transceiver carries this side's camera or mic, how the call falls back to the server's flipbook,
 * and how the flipbook keeps its frames small.
 */

export type SeatRole = 'giver' | 'recipient'
export type MediaKind = 'audio' | 'video'

/** Public STUN only: no TURN, so a call that cannot go device to device falls back to the flipbook. */
export const STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302']
/** A call that has not connected device to device by then falls back to the flipbook through the server. */
export const CONNECT_TIMEOUT_MS = 8000
/** The polite side waits this long before it offers, so the two rarely offer at the same moment. */
export const POLITE_DELAY_MS = 900
/**
 * The partner's seat went empty (their socket dropped): the call itself runs device to device and may
 * well be fine, so it is kept this long before it is hung up, in case they are back by then.
 */
export const PARTNER_GRACE_MS = 5000
/** A call that dropped to "disconnected" gets this long to come back by itself before its ICE restarts. */
export const DISCONNECT_GRACE_MS = 2500
/** While on the flipbook, the giver tries a fresh device-to-device call after these pauses, then stops trying. */
export const RETRY_AFTER_MS = [15_000, 45_000] as const
/**
 * A call whose ICE never even started by the timeout lost a signal on the way: the giver starts over
 * at once, the recipient this much later if the giver's fresh start has not reached it by then.
 */
export const IDLE_RETRY_POLITE_MS = 3000

/** A partner silent this long (not a single answer) gets a calm word instead of an endless "Calling…". */
export const UNANSWERED_MS = 20_000

/**
 * Whether this device's camera and mic must go: it held a seat, and the room, connected and having just
 * welcomed it, says it holds none now (the link was opened on another device). Whatever the page holds
 * while the line is down or reconnecting proves nothing, and still holding a seat keeps the switch.
 */
export function shouldStopMedia(held: SeatRole | null, now: SeatRole | 'spectator', connected: boolean): boolean {
  return connected && held !== null && now === 'spectator'
}

/**
 * "Perfect negotiation": when both sides offer at once, the polite one rolls its offer back and takes
 * the other's. The recipient is polite, the giver is not, on every device, so the two never both give way.
 */
export function isPolite(role: SeatRole): boolean {
  return role === 'recipient'
}

/** RTCConfiguration for the call. `blocked` (`?rtc=off`) gathers no candidate at all, so the call can never connect. */
export function iceConfig(blocked: boolean): RTCConfiguration {
  return blocked ? { iceServers: [], iceTransportPolicy: 'relay' } : { iceServers: [{ urls: STUN_SERVERS }] }
}

/**
 * The session id on the `o=` line of a description. It stays the same for the whole life of one
 * RTCPeerConnection, so a new one means the other side started over (a reload, a reset).
 */
export function sdpSession(sdp: string): string | null {
  const m = /^o=\S+ (\S+) /m.exec(sdp)
  return m ? m[1] : null
}

/** The other side's session is not the one this connection was talking to: start a fresh connection. */
export function isStale(known: string | null, incoming: string | null): boolean {
  return known !== null && incoming !== null && known !== incoming
}

/** Just enough of an RTCRtpTransceiver for the choices below. */
export interface TransceiverLike {
  mid: string | null
  direction: string
  currentDirection: string | null
  sender: { track: { kind: string } | null }
  receiver: { track: { kind: string; readyState: string } }
}

const alive = (t: TransceiverLike) => t.direction !== 'stopped' && t.currentDirection !== 'stopped'

/**
 * The transceiver this side sends its `kind` on: the one already sending, else one already negotiated,
 * else any that is not stopped. Reusing it means a toggle changes a direction, never adds a section.
 */
export function pickTransceiver<T extends TransceiverLike>(list: readonly T[], kind: MediaKind): T | null {
  const same = list.filter((t) => alive(t) && t.receiver.track.kind === kind)
  return same.find((t) => t.sender.track !== null) ?? same.find((t) => t.mid !== null) ?? same[0] ?? null
}

/**
 * The other side's `kind` track, if the negotiated direction says they send it. The direction, not the
 * track's `muted` flag: every camera toggle renegotiates it, whereas Chrome can leave a receiver track
 * flagged muted for good, media flowing, after an offer collision was rolled back.
 */
export function liveRemote<T extends TransceiverLike>(list: readonly T[], kind: MediaKind): T['receiver']['track'] | null {
  for (const t of list) {
    const track = t.receiver.track
    if (track.kind !== kind || !alive(t)) continue
    if ((t.currentDirection === 'sendrecv' || t.currentDirection === 'recvonly') && track.readyState === 'live') return track
  }
  return null
}

/** Where the call stands: nobody asked for it, connecting, device to device, or on the server's flipbook. */
export type Link = 'idle' | 'connecting' | 'p2p' | 'fallback'
export type LinkEvent = 'start' | 'connected' | 'timeout' | 'lost' | 'closed'

/**
 * A flipbook already running keeps running while a fresh attempt connects; only `connected`
 * takes the call off it, and only `closed` ends it.
 */
export function nextLink(link: Link, e: LinkEvent): Link {
  switch (e) {
    case 'start':
    case 'lost':
      return link === 'fallback' ? 'fallback' : 'connecting'
    case 'connected':
      return 'p2p'
    case 'timeout':
      return link === 'connecting' ? 'fallback' : link
    case 'closed':
      return 'idle'
  }
}

/** RTCPeerConnection's state, also where only the older ICE state is reported. */
export function peerState(pc: { connectionState?: string; iceConnectionState?: string }): 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed' {
  const c = pc.connectionState
  if (c === 'new' || c === 'connecting' || c === 'connected' || c === 'disconnected' || c === 'failed' || c === 'closed') return c
  switch (pc.iceConnectionState) {
    case 'connected':
    case 'completed':
      return 'connected'
    case 'checking':
      return 'connecting'
    case 'disconnected':
    case 'failed':
    case 'closed':
      return pc.iceConnectionState
    default:
      return 'new'
  }
}

/*
 * On the flipbook, the picture and the voice share one socket, first in, first out: every byte of
 * picture still waiting ahead of a voice chunk delays it, and the listener's jitter buffer cannot take
 * that delay back out. So while the voice is sent, the picture gives way first and by far.
 */
/** Without the voice: more than this waiting in the socket, the line is not keeping up; the flipbook skips a frame (and sends smaller ones). */
export const FLIPBOOK_HOLD_BYTES = 48_000
/**
 * With the voice: a frame is made only once the line has caught up (no more than this waiting, about
 * three chunks of voice), so no standing queue of pictures builds up ahead of the voice; on a weak
 * uplink the flipbook slows down to what the line has left over, and its frames shrink.
 */
export const FLIPBOOK_CLEAR_WITH_VOICE = 2_000
/**
 * ...and, once made, it goes only if, with what is waiting then, it stays under this: the voice's own
 * limit is never reached on a picture's account (it leaves room for a couple of chunks below
 * VOICE_BACKLOG_BYTES). A frame too big for it is dropped, and the next one is made smaller.
 */
export const FLIPBOOK_ROOM_WITH_VOICE = 14_000
/** More than this waiting in the socket, a voice chunk is dropped rather than queued: late speech is worse than a gap. */
export const VOICE_BACKLOG_BYTES = 16_000

/**
 * Before a frame is made: whether the line can take one now, with `buffered` bytes waiting and the
 * voice sent or not. It does not guess the frame's size: a size remembered from a frame too big would
 * hold every later one back, and none would be made to show that they have come out smaller.
 */
export function flipbookMayEncode(buffered: number, voice: boolean): boolean {
  return buffered <= (voice ? FLIPBOOK_CLEAR_WITH_VOICE : FLIPBOOK_HOLD_BYTES)
}

/** Once made: whether a frame of `frameBytes` may go, with `buffered` bytes waiting now and the voice sent or not. */
export function flipbookMaySend(buffered: number, frameBytes: number, voice: boolean): boolean {
  if (!voice) return buffered <= FLIPBOOK_HOLD_BYTES
  return buffered <= FLIPBOOK_CLEAR_WITH_VOICE && buffered + frameBytes <= FLIPBOOK_ROOM_WITH_VOICE
}

/** Whether a voice chunk may go now, with `buffered` bytes waiting in the socket. */
export function voiceMaySend(buffered: number): boolean {
  return buffered <= VOICE_BACKLOG_BYTES
}

/** Flipbook over the server: frames per second (under the room's 12) and the JPEG size each frame aims at. */
export const FALLBACK_FPS = 10
export const FALLBACK_TARGET_BYTES = 11_000
export const QUALITY_MIN = 0.35
export const QUALITY_MAX = 0.8
export const QUALITY_START = 0.6
const QUALITY_STEP = 0.05
/** A frame is kept under the server's MAX_FRAME_BYTES with room to spare; a bigger one is skipped. */
export const FLIPBOOK_MAX_SEND_BYTES = 60_000

/**
 * Next JPEG quality for the flipbook: down a step when a frame came out well over the target or the
 * socket is backing up, up a step when it came out well under, always within QUALITY_MIN..QUALITY_MAX.
 */
export function nextQuality(q: number, bytes: number, o: { target?: number; congested?: boolean } = {}): number {
  const target = o.target ?? FALLBACK_TARGET_BYTES
  let next = q
  if (o.congested || bytes > target * 1.25) next = q - QUALITY_STEP
  else if (bytes < target * 0.75) next = q + QUALITY_STEP
  return Math.round(Math.min(QUALITY_MAX, Math.max(QUALITY_MIN, next)) * 100) / 100
}

/**
 * The flipbook's pace, tick by tick: whether to make a frame now, the JPEG quality to make it at, and
 * whether the frame made may go. The line is looked at twice, before (has it caught up?) and after
 * (does this frame fit beside what waits now?), since the voice keeps coming while a frame is made.
 */
export class FlipbookPacer {
  quality = QUALITY_START

  /** Before a frame: whether to make one now. A line still busy skips the tick, and the next frames are made smaller. */
  ready(buffered: number, voice: boolean): boolean {
    if (flipbookMayEncode(buffered, voice)) return true
    this.quality = nextQuality(this.quality, 0, { congested: true })
    return false
  }

  /**
   * A frame of `bytes` came out (at `quality`): whether it goes, with `buffered` bytes waiting now.
   * Without the voice, as before: anything under the size cap. With it, a frame that does not fit
   * beside the voice is dropped and the next one is made smaller; since the next one is still made
   * (see `ready`), its smaller size is seen, and the picture comes back.
   */
  made(bytes: number, buffered: number, voice: boolean): boolean {
    this.quality = nextQuality(this.quality, bytes)
    if (bytes > FLIPBOOK_MAX_SEND_BYTES) return false
    if (!voice || flipbookMaySend(buffered, bytes, true)) return true
    this.quality = nextQuality(this.quality, 0, { congested: true })
    return false
  }
}
