import { useEffect, useState, type JSX } from 'react'
import { useLive, type Act } from '../pages/gift/liveStore'

/** How long a first-timer gets to find the gesture alone before the hint is printed, in ms. */
const HINT_AFTER_MS = 4000

const TEXT: Record<Act, string> = {
  swing: 'Swipe across the star to swing',
  pull: 'Drag your end of the ribbon',
  peel: 'Peel the paper with your finger',
}

/** The gesture, drawn small: a finger (the dot) and where it goes. Still under reduced motion. */
function Glyph({ act }: { act: Act }): JSX.Element {
  if (act === 'swing') {
    return (
      <svg className="ut-hint-g" viewBox="0 0 36 16" aria-hidden="true">
        <path d="M18 2.5l1.6 3.6 3.9.4-2.9 2.6.8 3.9-3.4-2-3.4 2 .8-3.9-2.9-2.6 3.9-.4Z" fill="none" stroke="currentColor" strokeOpacity=".55" strokeWidth="1" strokeLinejoin="round" />
        <path d="M3 8h30" stroke="currentColor" strokeOpacity=".3" strokeWidth="1" strokeDasharray="1 3" strokeLinecap="round" />
        <circle className="ut-hint-dot ut-hint-swipe" cx="5" cy="8" r="2.6" fill="currentColor" />
      </svg>
    )
  }
  if (act === 'pull') {
    // The recipient's end is the right-hand tail, up and to the right of this line: the arrow points at it.
    return (
      <svg className="ut-hint-g" viewBox="0 0 36 16" aria-hidden="true">
        <g className="ut-hint-point" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 13.5 17 3.5" />
          <path d="M11.5 3h6v5.5" />
        </g>
        <path d="M28 1.500v13" stroke="currentColor" strokeOpacity=".3" strokeWidth="1" strokeDasharray="1 3" strokeLinecap="round" />
        <circle className="ut-hint-dot ut-hint-drag" cx="28" cy="4" r="2.6" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg className="ut-hint-g" viewBox="0 0 36 16" aria-hidden="true">
      <path d="M8 2.500h20v11H8Z" fill="none" stroke="currentColor" strokeOpacity=".4" strokeWidth="1" strokeLinejoin="round" />
      <path d="M10 13 26 3.5" stroke="currentColor" strokeOpacity=".3" strokeWidth="1" strokeDasharray="1 3" strokeLinecap="round" />
      <circle className="ut-hint-dot ut-hint-peel" cx="11" cy="12.5" r="2.6" fill="currentColor" />
    </svg>
  )
}

/**
 * One line for someone opening a gift for the first time, alone: it appears
 * if their hands have done nothing for a few seconds, and goes the moment
 * they do the thing. Mount it with a `key` per gesture, so each one gets its
 * own wait.
 */
export function Hint(p: { act: Act }): JSX.Element | null {
  const acted = useLive((s) => s.acted[p.act])
  const [due, setDue] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setDue(true), HINT_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  if (acted || !due) return null
  return (
    <p className="ut-hint ut-mono" role="status">
      <Glyph act={p.act} />
      <span>{TEXT[p.act]}</span>
    </p>
  )
}
