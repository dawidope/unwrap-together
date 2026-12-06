/**
 * The audio worklet of the voice through the room (loaded by voiceRelay.ts into the page's audio
 * context): one processor takes this side's mic to 16 kHz μ-law chunks, the other plays the other
 * side's chunks through a jitter buffer. Both live in the context's one worklet scope, so the player
 * can tell the mic how loud the other side is right now (for the ducking against echo).
 *
 * Nothing here allocates per render quantum: buffers are made once and written over, and what goes
 * to the page is copied by the message itself (a finished chunk, a report in a Float64Array).
 */
import { VOICE_CHUNK_SAMPLES, VOICE_MARK, VOICE_RATE } from '../../shared/protocol'
import { Ducker, JitterBuffer, Level, Resampler, decodeUlaw, encodeUlawSample, shouldDuck } from './voice'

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

/**
 * This side's mic → mono → ducked → 16 kHz → μ-law, posted to the page 40 ms at a time, mark and all.
 * Reports [duck dB, own mic level] as a Float64Array.
 */
class VoiceCapture extends AudioWorkletProcessor {
  private readonly resampler = new Resampler(sampleRate, VOICE_RATE)
  private readonly ducker = new Ducker(sampleRate)
  /** What this side's mic hears, before the ducking: its own person (and any echo of the other side). */
  private readonly own = new Level(sampleRate)
  private mono = new Float32Array(128)
  /** The chunk being filled: posted (the message copies it) and filled again from the start. */
  private readonly chunk = new Uint8Array(1 + VOICE_CHUNK_SAMPLES)
  private fill = 0
  private readonly report = new Float64Array(2)
  private reportAt = 0
  private alive = true

  constructor() {
    super()
    this.chunk[0] = VOICE_MARK
    this.port.onmessage = (e: MessageEvent) => {
      if (e.data === 'stop') this.alive = false
    }
  }

  process(inputs: Float32Array[][]): boolean {
    if (!this.alive) return false
    const input = inputs[0]
    if (!input || input.length === 0) return true
    const n = input[0].length
    if (n === 0) return true
    // A render quantum is 128 frames; this grows only if a browser ever hands over more.
    if (this.mono.length < n) this.mono = new Float32Array(n)
    const mono = this.mono
    const channels = input.length
    for (let i = 0; i < n; i++) {
      let s = 0
      for (let c = 0; c < channels; c++) s += input[c][i]
      mono[i] = s / channels
    }
    this.own.feed(mono, n)
    const duck = shouldDuck(heard.level, this.own.value)
    for (let i = 0; i < n; i++) mono[i] *= this.ducker.next(duck)
    const k = this.resampler.process(mono, n)
    const y = this.resampler.out
    const chunk = this.chunk
    for (let i = 0; i < k; i++) {
      chunk[1 + this.fill++] = encodeUlawSample(y[i])
      if (this.fill === VOICE_CHUNK_SAMPLES) {
        this.port.postMessage(chunk)
        this.fill = 0
      }
    }
    if (currentTime >= this.reportAt) {
      this.reportAt = currentTime + REPORT_S
      this.report[0] = this.ducker.db
      this.report[1] = this.own.value
      this.port.postMessage(this.report)
    }
    return true
  }
}

/**
 * The other side's chunks (μ-law, 16 kHz, as Uint8Arrays) → this context's rate → jitter buffer → out.
 * Reports [buffered ms, playing (1/0), underruns, overflows, level] as a Float64Array.
 */
class VoicePlayback extends AudioWorkletProcessor {
  private readonly resampler = new Resampler(VOICE_RATE, sampleRate)
  private readonly jitter = new JitterBuffer(sampleRate)
  private readonly level = new Level(sampleRate)
  private pcm = new Float32Array(VOICE_CHUNK_SAMPLES)
  private readonly report = new Float64Array(5)
  private reportAt = 0
  private alive = true

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent) => {
      const d: unknown = e.data
      if (d instanceof Uint8Array) {
        const n = d.length
        if (this.pcm.length < n) this.pcm = new Float32Array(n)
        decodeUlaw(d, this.pcm, n)
        // `out` is read after `process`, which may have made it anew (the first, or a longer, chunk).
        const k = this.resampler.process(this.pcm, n)
        this.jitter.push(this.resampler.out, k)
      } else if (d === 'stop') {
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
      const r = this.report
      r[0] = j.bufferedMs
      r[1] = j.playing ? 1 : 0
      r[2] = j.underruns
      r[3] = j.overflows
      r[4] = this.level.value
      this.port.postMessage(r)
    }
    return true
  }
}

registerProcessor('ut-voice-capture', VoiceCapture)
registerProcessor('ut-voice-playback', VoicePlayback)
