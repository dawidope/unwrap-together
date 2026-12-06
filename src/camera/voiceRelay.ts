import workletUrl from './voiceWorklet.ts?worker&url'
import { roomEvents } from '../net/events'
import type { RoomConnection } from '../net/socket'
import type { SeatRole } from './rtcLogic'

/**
 * More than this still waiting in the socket: the line is not keeping up, and a voice chunk queued
 * behind it would only come late. It is dropped instead (the flipbook gives way well before, at 48 KB).
 */
const VOICE_BACKLOG_BYTES = 64_000

/** Where the relayed voice stands, for the page: what it may say about the voice, and whether a tap is needed. */
export interface RelayStatus {
  /** The worklet is in and the player is playing into the context. */
  up: boolean
  /** It cannot run here (no Web Audio worklet, or it failed to load). */
  failed: boolean
  /** A chunk of the other side's voice has come since it started. */
  heard: boolean
  /** The audio context runs (a suspended one needs a tap on phones). */
  running: boolean
}

/** For `?debug`: one look at the relayed voice. */
export interface RelayStats {
  up: boolean
  failed: boolean
  sending: boolean
  sentPerSec: number
  receivedPerSec: number
  /** Chunks dropped since the start because the socket was backed up. */
  skipped: number
  bufferedMs: number
  playing: boolean
  underruns: number
  overflows: number
  context: string
  /** The other side's voice, as loud as it plays here (peak, 0..1). */
  level: number
  /** This side's mic, after the ducking, and the ducking now (dB). */
  micLevel: number
  duckDb: number
}

export interface VoiceRelay {
  /** The mic to send (the call's own stream), or null to send nothing. */
  setMic(stream: MediaStream | null): void
  /** Opens the audio context, from a tap. */
  resume(): void
  stats(): RelayStats
  stop(): void
}

/** Times something happened in the last second. */
class PerSecond {
  private times: number[] = []
  hit(): void {
    const now = performance.now()
    this.times.push(now)
    if (this.times.length > 200 || now - this.times[0] > 2000) this.times = this.times.filter((t) => now - t < 1000)
  }
  rate(): number {
    const now = performance.now()
    return this.times.filter((t) => now - t < 1000).length
  }
}

const modules = new WeakMap<BaseAudioContext, Promise<void>>()
function loadWorklet(ctx: AudioContext): Promise<void> {
  let p = modules.get(ctx)
  if (!p) {
    p = ctx.audioWorklet.addModule(workletUrl)
    modules.set(ctx, p)
    p.catch(() => modules.delete(ctx))
  }
  return p
}

/**
 * The voice through the room, both ways, while the call cannot go device to device: the other side's
 * chunks play in `context` (straight to its output, not through the sound effects' switch), and this
 * side's mic, while one is given, goes out in 16 kHz μ-law chunks of 40 ms. Nothing of it is kept.
 */
export function startVoiceRelay(o: {
  context: AudioContext | null
  line: Pick<RoomConnection, 'sendVoice' | 'buffered'>
  partner: SeatRole
  onStatus(s: RelayStatus): void
}): VoiceRelay {
  const ctx = o.context
  const status: RelayStatus = { up: false, failed: false, heard: false, running: ctx?.state === 'running' }
  const sent = new PerSecond()
  const received = new PerSecond()
  let stopped = false
  let skipped = 0
  let mic: MediaStream | null = null
  let player: AudioWorkletNode | null = null
  let capture: { node: AudioWorkletNode; source: MediaStreamAudioSourceNode; track: MediaStreamTrack; ended(): void } | null = null
  let played = { bufferedMs: 0, playing: false, underruns: 0, overflows: 0, level: 0 }
  let captured = { duckDb: 0, level: 0 }
  const tell = () => {
    if (!stopped) o.onStatus({ ...status })
  }

  const stats = (): RelayStats => ({
    up: status.up,
    failed: status.failed,
    sending: !!capture && capture.track.enabled && capture.track.readyState === 'live',
    sentPerSec: sent.rate(),
    receivedPerSec: received.rate(),
    skipped,
    ...played,
    context: ctx?.state ?? 'none',
    micLevel: captured.level,
    duckDb: captured.duckDb,
  })

  if (!ctx || !('audioWorklet' in ctx) || typeof AudioWorkletNode === 'undefined') {
    status.failed = true
    tell()
    return { setMic() {}, resume() {}, stats, stop() { stopped = true } }
  }

  const onState = () => {
    status.running = ctx.state === 'running'
    tell()
  }
  ctx.addEventListener('statechange', onState)

  const offVoice = roomEvents.on((e) => {
    if (e.t !== 'voice' || e.role !== o.partner || stopped) return
    received.hit()
    if (!status.heard) {
      status.heard = true
      tell()
    }
    // A shut context plays nothing: what came meanwhile would only pile up and come out late.
    if (!player || ctx.state !== 'running') return
    const copy = e.ulaw.slice()
    player.port.postMessage(copy.buffer, [copy.buffer])
  })

  function detachMic() {
    const c = capture
    capture = null
    if (!c) return
    c.track.removeEventListener('ended', c.ended)
    c.node.port.onmessage = null
    c.node.port.postMessage({ t: 'stop' })
    c.source.disconnect()
    c.node.disconnect()
    captured = { duckDb: 0, level: 0 }
  }

  function attachMic() {
    const track = mic?.getAudioTracks().find((t) => t.readyState === 'live') ?? null
    if (capture && capture.track === track) return
    detachMic()
    if (!track || !player || stopped) return
    try {
      const source = ctx!.createMediaStreamSource(new MediaStream([track]))
      const node = new AudioWorkletNode(ctx!, 'ut-voice-capture', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      })
      node.port.onmessage = (e: MessageEvent) => {
        const d: unknown = e.data
        if (d instanceof ArrayBuffer) {
          // Muted (or gone): not a byte leaves, not even silence.
          if (stopped || !track.enabled || track.readyState !== 'live') return
          if (o.line.buffered() > VOICE_BACKLOG_BYTES) {
            skipped++
            return
          }
          o.line.sendVoice(d)
          sent.hit()
        } else if ((d as { t?: string } | null)?.t === 'capture') {
          captured = d as typeof captured
        }
      }
      source.connect(node)
      // It writes nothing out; connected only so that the context runs it.
      node.connect(ctx!.destination)
      const ended = () => detachMic()
      track.addEventListener('ended', ended)
      capture = { node, source, track, ended }
    } catch {
      /* a mic this context cannot take (Firefox, at another sample rate): this side is not sent, the other side is still heard */
    }
  }

  loadWorklet(ctx).then(
    () => {
      if (stopped) return
      try {
        player = new AudioWorkletNode(ctx, 'ut-voice-playback', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] })
      } catch {
        status.failed = true
        tell()
        return
      }
      player.port.onmessage = (e: MessageEvent) => {
        const d = e.data as { t?: string } | null
        if (d?.t === 'playback') played = d as unknown as typeof played
      }
      player.connect(ctx.destination)
      status.up = true
      attachMic()
      tell()
    },
    () => {
      status.failed = true
      tell()
    },
  )
  tell()

  return {
    setMic(stream) {
      mic = stream
      attachMic()
    },
    resume() {
      if (!stopped && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => undefined)
    },
    stats,
    stop() {
      if (stopped) return
      stopped = true
      offVoice()
      ctx.removeEventListener('statechange', onState)
      detachMic()
      const p = player
      player = null
      if (p) {
        p.port.onmessage = null
        p.port.postMessage({ t: 'stop' })
        p.disconnect()
      }
    },
  }
}
