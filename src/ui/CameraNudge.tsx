import { useEffect, useState, type JSX } from 'react'
import { useLive } from '../pages/gift/liveStore'

/** Left alone for this long, the slip puts itself away, and that counts as "not now". */
const TUCK_AWAY_MS = 12_000

/**
 * One slip under the faces, for someone whose camera is off: the other one has just turned theirs
 * on, or (in the demo, where the elf has none) their own reaction is the point. It asks once. Put
 * away, left alone, or answered by turning the camera on and off again, it does not come back in
 * this visit. The camera only ever starts from the tap on its button.
 */
export function CameraNudge(p: {
  /** Who is on the other end. */
  partner: string
  /** This side's camera is on (or the browser is asking). */
  on: boolean
  /** It cannot be had (blocked, or none): nothing to ask for. */
  unavailable: boolean
  /** The demo, with the elf on the other end: ask on its own account, once the opening is on. */
  demo: boolean
  /** A moment when a slip may be up: the opening, not the climax or the reveal. */
  open: boolean
  onTurnOn(): void
}): JSX.Element | null {
  const theirs = useLive((s) => !!s.remote || !!s.theirs)
  const [closed, setClosed] = useState(false)
  // The switch was used: whatever it says now is this person's answer.
  useEffect(() => {
    if (p.on) setClosed(true)
  }, [p.on])

  const show = !closed && !p.on && !p.unavailable && p.open && (theirs || p.demo)
  useEffect(() => {
    if (!show) return
    const timer = setTimeout(() => setClosed(true), TUCK_AWAY_MS)
    return () => clearTimeout(timer)
  }, [show])

  if (!show) return null
  return (
    <aside className="ut-camask" aria-label="Your camera">
      <p role="status">
        {theirs ? `${p.partner} turned their camera on` : 'See your reaction at the end'}
      </p>
      <button type="button" className="ut-btn-s ut-fill" onClick={p.onTurnOn}>{theirs ? 'Turn yours on' : 'Turn on camera'}</button>
      {/* Words where there is room for them; on a phone, a cross that says the same to a screen reader. */}
      <button type="button" className="ut-camask-no" aria-label="Not now" onClick={() => setClosed(true)}>
        <span aria-hidden="true">Not now</span>
        <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
    </aside>
  )
}
