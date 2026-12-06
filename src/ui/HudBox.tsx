import type { JSX } from 'react'
import type { Role } from '../../shared/protocol'
import { PEEL_REVEAL_RATIO, TILE_COUNT } from '../../shared/rules'
import { useLive } from '../pages/gift/liveStore'
import { Tag } from './Tag'

const cap = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

/**
 * The box's cue, on the tag under it. While the ribbon is on: "Pull together", with each
 * grip in numbers under the gauge the twine has become. Then the
 * recipient peels and the giver watches, with one bar that fills as the
 * paper comes off. The grips and the peel count come from the live store, so
 * this is all that renders on a pull or a tear.
 */
export function HudBox(p: {
  role: Role
  phase: 'together' | 'open'
  /** Who we are waiting for, while the opening is paused. */
  waitingFor?: string
  from: string
  to: string
}): JSX.Element {
  const pull = useLive((s) => s.pull)
  const peeled = useLive((s) => Math.min(1, s.peeled / TILE_COUNT))
  const giver = p.role === 'giver'
  const mine = giver ? pull.giver : pull.recipient
  const theirs = giver ? pull.recipient : pull.giver
  const partner = cap(giver ? p.to : p.from)
  const pct = (n: number) => Math.round(n * 100)
  const off = Math.min(1, peeled / PEEL_REVEAL_RATIO)

  if (p.waitingFor) {
    return (
      <Tag as="section" small className="ut-cue ut-hud" aria-label="Box">
        <h2 className="ut-hud-title ut-hud-wait" role="status">Waiting for {p.waitingFor} to come back…</h2>
        <div className="ut-gauge-cap"><span>Paused. Nothing is lost.</span></div>
      </Tag>
    )
  }

  if (p.phase === 'together') {
    return (
      <Tag as="section" small className="ut-cue ut-hud" aria-label="Box">
        <p className="ut-roles">First, the ribbon.</p>
        <h2 className="ut-hud-title">{p.role === 'spectator' ? 'Watch.' : 'Pull together.'}</h2>
        {p.role === 'spectator' ? (
          <div className="ut-gauge-cap"><span><b>{cap(p.to)} {pct(pull.recipient)}%</b></span><span><b>{cap(p.from)} {pct(pull.giver)}%</b></span></div>
        ) : (
          <div className="ut-gauge-cap"><span><b>You {pct(mine)}%</b></span><span><b>{partner} {pct(theirs)}%</b></span></div>
        )}
        <p className="ut-sub">
          {p.role === 'spectator'
            ? 'The knot gives when they are both past the mark.'
            : 'Hold your end and pull down. The knot gives when you are both past the mark.'}
        </p>
      </Tag>
    )
  }

  return (
    <Tag as="section" small className="ut-cue ut-hud" aria-label="Box">
      <p className="ut-roles">Then, the paper.</p>
      <h2 className="ut-hud-title">
        {p.role === 'recipient' ? 'Peel the paper.' : `${p.to.charAt(0).toUpperCase() + p.to.slice(1)} is unwrapping…`}
      </h2>
      <div className="ut-peelbar" role="img" aria-label={`${pct(off)} percent of the paper is off`}><i style={{ width: `${off * 100}%` }} /></div>
      <div className="ut-gauge-cap">
        <span>{p.role === 'recipient' ? `Drag across the box. ${p.from.charAt(0).toUpperCase() + p.from.slice(1)} sees every tear.` : 'You see every tear as it happens.'}</span>
        <span><b>{pct(off)}%</b></span>
      </div>
    </Tag>
  )
}
