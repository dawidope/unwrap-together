/**
 * The audio worklet of the voice through the room (loaded by voiceRelay.ts into the page's audio
 * context): one processor takes this side's mic to 16 kHz μ-law chunks, the other plays the other
 * side's chunks through a jitter buffer. Both live in the context's one worklet scope, so the player
 * can tell the mic how loud the other side is right now (for the ducking against echo).
 */
import { VOICE_CHUNK_SAMPLES, VOICE_MARK, VOICE_RATE } from '../../shared/protocol'
import { DUCK_THRESHOLD, Ducker, JitterBuffer, Level, Resampler, decodeUlaw, encodeUlawSample } from './voice'

// The worklet scope's own globals (not in the DOM's types).
declare const sampleRate: number
declare const currentTime: number
declare function registerProcessor(name: string, ctor: unknown): void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

/** How loud the other side's voice plays here now (see Level). */
const heard = { level: 0 }
/** Seconds between two reports to the page. */
const REPORT_S = 0.25

/** This side's mic → mono → ducked → 16 kHz → μ-law, posted to the page 40 ms at a time, mark and all. */
class VoiceCapture extends AudioWorkletProcessor {
  private readonly resampler = new Resampler(sampleRate, VOICE_RATE)
  private readonly ducker = new Ducker(sampleRate)
  private readonly level = new Level(sampleRate)
  private mono = new Float32Array(128)
  private chunk = VoiceCapture.fresh()
  private fill = 0
  private reportAt = 0
  private alive = true

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent) => {
      if ((e.data as { t?: string } | null)?.t === 'stop') this.alive = false
    }
  }

  private static fresh(): Uint8Array {
    const c = new Uint8Array(1 + VOICE_CHUNK_SAMPLES)
    c[0] = VOICE_MARK
    return c
  }

  process(inputs: Float32Array[][]): boolean {
    if (!this.alive) return false
    const input = inputs[0]
    if (!input || input.length === 0 || input[0].length === 0) return true
    const n = input[0].length
    if (this.mono.length < n) this.mono = new Float32Array(n)
    const mono = this.mono.subarray(0, n)
    const loud = heard.level > DUCK_THRESHOLD
    for (let i = 0; i < n; i++) {
      let s = 0
      for (let c = 0; c < input.length; c++) s += input[c][i]
      mono[i] = (s / input.length) * this.ducker.next(loud)
    }
    this.level.feed(mono)
    const y = this.resampler.process(mono)
    for (let i = 0; i < y.length; i++) {
      this.chunk[1 + this.fill++] = encodeUlawSample(y[i])
      if (this.fill === VOICE_CHUNK_SAMPLES) {
        const done = this.chunk
        this.port.postMessage(done.buffer, [done.buffer])
        this.chunk = VoiceCapture.fresh()
        this.fill = 0
      }
    }
    if (currentTime >= this.reportAt) {
      this.reportAt = currentTime + REPORT_S
      this.port.postMessage({ t: 'capture', duckDb: this.ducker.db, level: this.level.value })
    }
    return true
  }
}

/** The other side's chunks (μ-law, 16 kHz) → this context's rate → jitter buffer → out. */
class VoicePlayback extends AudioWorkletProcessor {
  private readonly resampler = new Resampler(VOICE_RATE, sampleRate)
  private readonly jitter = new JitterBuffer(sampleRate)
  private readonly level = new Level(sampleRate)
  private pcm = new Float32Array(VOICE_CHUNK_SAMPLES)
  private reportAt = 0
  private alive = true

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent) => {
      const d: unknown = e.data
      if (d instanceof ArrayBuffer) {
        const bytes = new Uint8Array(d)
        if (this.pcm.length < bytes.length) this.pcm = new Float32Array(bytes.length)
        const pcm = this.pcm.subarray(0, bytes.length)
        decodeUlaw(bytes, pcm)
        this.jitter.push(this.resampler.process(pcm))
      } else if ((d as { t?: string } | null)?.t === 'stop') {
        this.alive = false
        heard.level = 0
      }
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (!this.alive) return false
    const out = outputs[0]
    if (!out || out.length === 0) return true
    this.jitter.pull(out[0])
    for (let c = 1; c < out.length; c++) out[c].set(out[0])
    heard.level = this.level.feed(out[0])
    if (currentTime >= this.reportAt) {
      this.reportAt = currentTime + REPORT_S
      const j = this.jitter
      this.port.postMessage({ t: 'playback', bufferedMs: j.bufferedMs, playing: j.playing, underruns: j.underruns, overflows: j.overflows, level: this.level.value })
    }
    return true
  }
}

registerProcessor('ut-voice-capture', VoiceCapture)
registerProcessor('ut-voice-playback', VoicePlayback)
