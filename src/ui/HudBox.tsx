import type { JSX } from 'react'
import type { Role } from '../../shared/protocol'
import { PEEL_REVEAL_RATIO } from '../../shared/rules'

/**
 * The box's captions. While the ribbon is on: "Pull together", with each
 * grip in numbers under the gauge the presence line has become. Then the
 * recipient peels and the giver watches, with one hairline that fills as the
 * paper comes off.
 */
export function HudBox(p: {
  role: Role
  phase: 'together' | 'open'
  /** Who we are waiting for, while the opening is paused. */
  waitingFor?: string
  from: string
  to: string
  /** Grip on each end of the ribbon, 0..1. */
  pull: { giver: number; recipient: number }
  /** Share of the paper that is off, 0..1. */
  peeled: number
}): JSX.Element {
  const giver = p.role === 'giver'
  const mine = giver ? p.pull.giver : p.pull.recipient
  const theirs = giver ? p.pull.recipient : p.pull.giver
  const partner = giver ? p.to : p.from
  const pct = (n: number) => Math.round(n * 100)
  const off = Math.min(1, p.peeled / PEEL_REVEAL_RATIO)

  if (p.waitingFor) {
    return (
      <section className="ut-hud" aria-label="Box">
        <h2 className="ut-hud-title ut-hud-wait" role="status">Waiting for <em>{p.waitingFor}</em> to come back…</h2>
        <div className="ut-gauge-cap ut-mono"><span>Paused · nothing is lost</span></div>
      </section>
    )
  }

  if (p.phase === 'together') {
    return (
      <section className="ut-hud" aria-label="Box">
        <div className="ut-roles ut-mono"><span>Step 1 of 3 · Ribbon</span></div>
        <h2 className="ut-hud-title">{p.role === 'spectator' ? 'Watch.' : 'Pull together.'}</h2>
        {p.role === 'spectator' ? (
          <div className="ut-gauge-cap ut-mono"><span><b>{p.to} {pct(p.pull.recipient)}</b></span><span><b>{pct(p.pull.giver)} {p.from}</b></span></div>
        ) : (
          <div className="ut-gauge-cap ut-mono"><span><b>You {pct(mine)}</b></span><span><b>{pct(theirs)} {partner}</b></span></div>
        )}
        <p className="ut-sub">
          {p.role === 'spectator'
            ? 'The knot gives when they are both past the mark.'
            : 'Hold your end and pull down. The knot gives when you are both past the mark.'}
        </p>
      </section>
    )
  }

  return (
    <section className="ut-hud" aria-label="Box">
      <div className="ut-roles ut-mono"><span>Step 2 of 3 · Paper</span></div>
      <h2 className="ut-hud-title">
        {p.role === 'recipient' ? 'Peel the paper.' : <><em>{p.to}</em> is unwrapping…</>}
      </h2>
      <div className="ut-peelbar" role="img" aria-label={`${pct(off)} percent of the paper is off`}><i style={{ width: `${off * 100}%` }} /></div>
      <div className="ut-gauge-cap ut-mono">
        <span><b>{pct(off)}%</b></span>
        <span>{p.role === 'recipient' ? `Drag across the box · ${p.from} sees every tear` : 'Every tear, live'}</span>
      </div>
    </section>
  )
}
