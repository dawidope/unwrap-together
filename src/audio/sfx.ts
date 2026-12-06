import { recipes, type Voice } from './recipes'

export type Sfx =
  | 'rustle' | 'rip' | 'zip' | 'whack' | 'crack' | 'splinter' | 'whoosh' | 'inhale' | 'burst' | 'shimmer'
  | 'chime' | 'thump' | 'join' | 'bells' | 'reveal'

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
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((fn) => fn())

/** The one way the context is opened again: by a gesture, or when the page is looked at again. */
function resume(): void {
  if (!ac || ac.state === 'running') return
  ac.resume().then(notify, notify)
}

function ensure(): boolean {
  if (ac) return true
  const Ctor = typeof window !== 'undefined' ? window.AudioContext ?? (window as any).webkitAudioContext : undefined
  if (!Ctor) return false
  ac = new Ctor() as AudioContext
  ac.addEventListener('statechange', notify)
  // Android suspends the context while the page is in the background; bring it back when it is shown.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resume()
  })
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
    resume()
    notify()
  },
  /**
   * The page's one audio context (made if need be; it may still be shut until a gesture), or null without
   * Web Audio. The call's voice through the room plays in it too, straight to the output: the sound
   * switch, which is for the effects, does not silence it. Opened by `unlock`, like the effects.
   */
  context(): AudioContext | null {
    return ensure() ? ac : null
  },
  /** The context is open and sound can be heard. False where there is no Web Audio at all. */
  running(): boolean {
    return ac?.state === 'running'
  },
  /** Calls `fn` whenever the context may have opened or shut (a gesture, a suspension in the background), or the sound was muted or unmuted. */
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** `delay` is in seconds from now; the sound keeps the rate time runs at when it is asked for. */
  play(name: Sfx, o?: { gain?: number; rate?: number; delay?: number }): void {
    if (!ac || !master || !noise || isMutedNow()) return
    const recipe = recipes[name]
    if (!recipe) return
    const nodes: AudioNode[] = []
    const delay = Math.max(0, o?.delay ?? 0)
    const v: Voice = {
      ac,
      out: master,
      noise,
      t0: ac.currentTime + 0.005 + delay,
      g: o?.gain ?? 1,
      r: effectiveRate(o?.rate, timeScale),
      add: (n) => (nodes.push(n), n),
    }
    const dur = recipe(v)
    setTimeout(() => nodes.forEach((n) => n.disconnect()), (dur + delay + 0.1) * 1000)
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
    notify()
  },
  muted(): boolean {
    return isMutedNow()
  },
}
