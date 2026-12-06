import { useEffect, useState, type JSX } from 'react'
import { CLIP_FRAME_MS, CLIP_HOLD_MS } from '../lib/reactionGif'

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
    const timer = setTimeout(() => setI(at >= last ? 0 : at + 1), at >= last ? CLIP_HOLD_MS : CLIP_FRAME_MS)
    return () => clearTimeout(timer)
  }, [playing, at, last])

  if (frames.length === 0) return null
  return (
    <figure className="ut-reaction">
      <img src={frames[at]} alt="Their reaction as the gift opened" />
      <figcaption>
        <span aria-hidden="true">{at + 1} of {frames.length}</span>
        <button type="button" className="ut-btn-s" aria-pressed={playing} onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </figcaption>
    </figure>
  )
}
