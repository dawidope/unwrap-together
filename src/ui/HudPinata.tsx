import { useEffect, useId, useImperativeHandle, useRef, type JSX, type Ref } from 'react'
import type { Role } from '../../shared/protocol'
import { roomEvents } from '../net/events'

/** The crack that runs across the rail as the star gives way (mockup frame 07). */
const CRACK = 'M0 13l22-6 14 9 26-11 18 12 24-9 16 8 28-12 20 13 22-8 18 7 26-10 16 9 24-8 20 9 22-6 6 3'

/** "Mia’s", "The Elves’". */
export const possessive = (name: string) => (/s$/i.test(name.trim()) ? `${name}’` : `${name}’s`)

export interface HudPinataHandle {
  /** The giver's own hand on the rope, in [-1, 1], as the scene reports it. */
  rope(x: number, y: number): void
}

/**
 * The piñata's captions: who does what, the title of the moment, and the
 * crack that counts the damage (the number of hits depends on force, so the
 * measure is a crack, with light in it). On the right edge runs the rope: the
 * giver's grip, or for everyone else a brass marker of where the giver holds it.
 */
export function HudPinata(p: {
  role: Role
  phase: 'together' | 'open'
  /** Who we are waiting for, while the opening is paused. */
  waitingFor?: string
  from: string
  to: string
  /** A demo: the giver is a phone standing in for the elf, and the one swinging has no name, only another screen. */
  demo?: boolean
  damage: number
  hits: number
  hp: number
  ref?: Ref<HudPinataHandle>
}): JSX.Element {
  const clip = useId()
  const hand = useRef<HTMLSpanElement>(null)
  const place = (y: number) => {
    if (hand.current) hand.current.style.top = `${50 - Math.max(-1, Math.min(1, y)) * 40}%`
  }
  useImperativeHandle(p.ref, () => ({ rope: (_x, y) => place(y) }), [])
  useEffect(() => {
    if (p.role === 'giver') return
    return roomEvents.on((e) => {
      if (e.t === 'rope') place(e.y)
    })
  }, [p.role])

  const share = Math.max(0, Math.min(1, p.damage / p.hp))
  const giver = p.role === 'giver'
  const swinger = p.role === 'recipient'
  const title = p.waitingFor
    ? null
    : p.phase === 'together'
      ? giver ? 'Take the rope.' : swinger ? 'Get ready.' : 'Lights down.'
      : giver ? 'Hold the rope.' : swinger ? 'Swing.' : 'Watch.'
  const hint = p.phase === 'together'
    ? 'The star is yours in a moment'
    : giver ? `Lift it as ${p.demo ? 'they swing on the other screen' : `${p.to} swings`}. Not every time.` : swinger ? 'Swipe across the star' : `${p.to} swings · ${p.from} holds the rope`

  return (
    <>
      <div className={giver ? 'ut-ropeline ut-big' : 'ut-ropeline'} aria-hidden="true">
        {giver && <span className="ut-ar ut-up">▲</span>}
        <span className="ut-hand" ref={hand}>
          {giver ? (
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M5 8h12M5 11h12M5 14h12" /></svg>
          ) : (
            (p.from.trim()[0] ?? '?').toUpperCase()
          )}
        </span>
        {giver && <span className="ut-ar ut-down">▼</span>}
        <small className="ut-mono">{giver ? 'Drag the rope' : `${possessive(p.from)} rope`}</small>
      </div>

      <section className="ut-hud" aria-label="Piñata">
        <div className="ut-roles ut-mono">
          <span className={giver ? 'ut-me' : undefined}>{giver ? 'You — hold the rope' : `${p.from} — holds the rope`}</span>
          <span className={swinger ? 'ut-me' : undefined}>{swinger ? 'You — swing' : `${p.to} — swings`}</span>
        </div>
        {p.waitingFor ? (
          <h2 className="ut-hud-title ut-hud-wait" role="status">Waiting for <em>{p.waitingFor}</em> to come back…</h2>
        ) : (
          <h2 className="ut-hud-title">{title}</h2>
        )}
        <svg className="ut-crack" viewBox="0 0 342 26" preserveAspectRatio="none" role="img" aria-label={`Crack meter: ${p.hits} hits, ${Math.round(share * 100)} percent broken`}>
          <path d={CRACK} fill="none" stroke="currentColor" strokeOpacity=".28" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <clipPath id={clip}><rect className="ut-done-clip" x="0" y="-10" height="46" width={342 * share} style={{ width: 342 * share }} /></clipPath>
          <path className="ut-done" d={CRACK} clipPath={`url(#${clip})`} fill="none" strokeWidth="2.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="ut-gauge-cap ut-mono">
          <span><b>Hit {p.hits}</b></span>
          <span>{p.waitingFor ? 'Paused · nothing is lost' : hint}</span>
          {share >= 0.66 && !giver && <span><b>Nearly there</b></span>}
        </div>
      </section>
    </>
  )
}
