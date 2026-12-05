import { recipes, type Voice } from './recipes'

export type Sfx = 'rustle' | 'rip' | 'zip' | 'whack' | 'crack' | 'whoosh' | 'burst' | 'chime' | 'thump' | 'join'

const KEY = 'ut.muted'

// Pure helpers (unit-tested; Web Audio is not available under vitest/node).
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
export function readMuted(s: StorageLike | undefined): boolean {
  try {
    return s?.getItem(KEY) === '1'
  } catch {
    return false
  }
}
export function writeMuted(s: StorageLike | undefined, m: boolean): void {
  try {
    s?.setItem(KEY, m ? '1' : '0')
  } catch {
    /* storage unavailable */
  }
}
export function effectiveRate(base: number | undefined, get: () => number): number {
  const t = get()
  return (base ?? 1) * Math.max(0.35, Number.isFinite(t) ? t : 1)
}

const store = (): StorageLike | undefined => (typeof localStorage !== 'undefined' ? localStorage : undefined)

let timeScale: () => number = () => 1
export function setTimeScaleSource(get: () => number): void {
  timeScale = get
}

let isMuted: boolean | null = null
let ac: AudioContext | null = null
let master: GainNode | null = null
let noise: AudioBuffer | null = null
let loopNode: { g: GainNode; src: AudioBufferSourceNode; nodes: AudioNode[] } | null = null

function ensure(): boolean {
  if (ac) return true
  const Ctor = typeof window !== 'undefined' ? window.AudioContext ?? (window as any).webkitAudioContext : undefined
  if (!Ctor) return false
  ac = new Ctor() as AudioContext
  const comp = ac.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.knee.value = 24
  comp.ratio.value = 6
  comp.attack.value = 0.003
  comp.release.value = 0.2
  master = ac.createGain()
  master.gain.value = 0.8
  master.connect(comp).connect(ac.destination)
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return true
}

function isMutedNow(): boolean {
  if (isMuted === null) isMuted = readMuted(store())
  return isMuted
}

export const sfx = {
  /**
   * Opens the audio context. Browsers only allow it inside a user gesture, and which events count
   * differs (a touch's pointerdown does not), so call it on every candidate until `running()`.
   */
  unlock(): void {
    if (!ensure()) return
    if (ac!.state !== 'running') void ac!.resume().catch(() => {})
  },
  /** The context is open and sound can be heard. False where there is no Web Audio at all. */
  running(): boolean {
    return ac?.state === 'running'
  },
  play(name: Sfx, o?: { gain?: number; rate?: number }): void {
    if (!ac || !master || !noise || isMutedNow()) return
    const recipe = recipes[name]
    if (!recipe) return
    const nodes: AudioNode[] = []
    const v: Voice = {
      ac,
      out: master,
      noise,
      t0: ac.currentTime + 0.005,
      g: o?.gain ?? 1,
      r: effectiveRate(o?.rate, timeScale),
      add: (n) => (nodes.push(n), n),
    }
    const dur = recipe(v)
    setTimeout(() => nodes.forEach((n) => n.disconnect()), (dur + 0.1) * 1000)
  },
  loop(_name: 'rustle', on: boolean): void {
    if (!ac || !master || !noise) return
    const t = ac.currentTime
    if (!on) {
      const l = loopNode
      if (!l) return
      loopNode = null
      l.g.gain.cancelScheduledValues(t)
      l.g.gain.setValueAtTime(l.g.gain.value, t)
      l.g.gain.linearRampToValueAtTime(0, t + 0.08)
      l.src.stop(t + 0.1)
      setTimeout(() => l.nodes.forEach((n) => n.disconnect()), 250)
      return
    }
    if (loopNode || isMutedNow()) return
    const src = ac.createBufferSource()
    src.buffer = noise
    src.loop = true
    const bp = ac.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 3200
    bp.Q.value = 0.7
    const lfo = ac.createOscillator()
    lfo.frequency.value = 9
    const lfoG = ac.createGain()
    lfoG.gain.value = 0.05
    const g = ac.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.12, t + 0.06)
    lfo.connect(lfoG).connect(g.gain)
    src.connect(bp).connect(g).connect(master)
    src.start(t, Math.random() * 1.5)
    lfo.start(t)
    src.addEventListener('ended', () => lfo.stop())
    loopNode = { g, src, nodes: [src, bp, lfo, lfoG, g] }
  },
  setMuted(m: boolean): void {
    isMuted = m
    writeMuted(store(), m)
    if (m) sfx.loop('rustle', false)
  },
  muted(): boolean {
    return isMutedNow()
  },
}
