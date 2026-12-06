import { useEffect, useState, type JSX } from 'react'
import { CLIP_FRAME_MS, CLIP_HOLD_MS } from '../lib/clipTiming'

const prefersStill = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The reaction clip as an instant print. Without frames it is still developing: the print is out,
 * its picture dark. With them the picture comes up and the clip plays in it as a stepped flipbook,
 * at the speed it was recorded, a 1 s hold on the last frame, then again. A tap on the picture
 * pauses it. With reduced motion nothing pops or develops, and the clip waits for a tap (the
 * print's margin says so).
 */
export function ReactionPlayer(p: {
  /** The clip; null (or empty) while it is not there yet. */
  frames: readonly string[] | null
  /** Whose face it is, for a screen reader: "Your reaction as the gift opened". */
  alt: string
  /** What to call the print while it has no picture yet. */
  developing?: string
}): JSX.Element {
  const frames = p.frames && p.frames.length > 0 ? p.frames : null
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(() => !prefersStill())
  const last = frames ? frames.length - 1 : 0
  const at = Math.min(i, last)

  useEffect(() => {
    if (!frames || !playing || last < 1) return
    const timer = setTimeout(() => setI(at >= last ? 0 : at + 1), at >= last ? CLIP_HOLD_MS : CLIP_FRAME_MS)
    return () => clearTimeout(timer)
  }, [frames, playing, at, last])

  return (
    <figure className={frames ? 'ut-reaction' : 'ut-reaction ut-developing'}>
      {frames ? (
        <button
          type="button"
          className="ut-reaction-pic"
          aria-pressed={!playing}
          aria-label={playing ? 'Pause the clip' : 'Play the clip'}
          onClick={() => setPlaying(!playing)}
        >
          <img src={frames[at]} alt={p.alt} draggable={false} />
          <span className="ut-reaction-film" aria-hidden="true" />
        </button>
      ) : (
        <div className="ut-reaction-pic" role="img" aria-label={p.developing ?? 'The clip, developing'}>
          <span className="ut-reaction-film" aria-hidden="true" />
        </div>
      )}
      <figcaption aria-hidden="true">{frames && !playing ? 'Tap to play' : ''}</figcaption>
    </figure>
  )
}
