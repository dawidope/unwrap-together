import { useEffect, useState, type JSX } from 'react'

const FPS = 8
const HOLD_MS = 1000

const prefersStill = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** The reaction clip as a stepped flipbook in a polaroid frame: hard cuts at 8 fps, a 1 s hold on the last frame, then again. */
export function ReactionPlayer({ frames }: { frames: string[] }): JSX.Element | null {
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(() => !prefersStill())
  const last = frames.length - 1
  const at = Math.min(i, Math.max(last, 0))

  useEffect(() => {
    if (!playing || last < 1) return
    const timer = setTimeout(() => setI(at >= last ? 0 : at + 1), at >= last ? HOLD_MS : 1000 / FPS)
    return () => clearTimeout(timer)
  }, [playing, at, last])

  if (frames.length === 0) return null
  return (
    <figure className="ut-reaction">
      <img src={frames[at]} alt="Their reaction as the gift opened" />
      <figcaption>
        <span className="ut-mono" aria-hidden="true">
          {String(at + 1).padStart(2, '0')} / {String(frames.length).padStart(2, '0')}
        </span>
        <button type="button" className="ut-btn-s" aria-pressed={playing} onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </figcaption>
    </figure>
  )
}
