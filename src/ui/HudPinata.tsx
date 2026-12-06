import { useEffect, useImperativeHandle, useRef, type JSX, type Ref } from 'react'
import type { Role } from '../../shared/protocol'
import { roomEvents } from '../net/events'
import { Star7 } from './Star7'
import { Tag } from './Tag'

/** A full-power hit takes this much (see `damageFor`): one star is stamped for each of them the star can take. */
const FULL_HIT = 3
/** Each stamp lands a little askew, the same way every time. */
const TILT = [-8, 6, -3, 9, -6, 4, -10, 7, -4, 8, -7, 5]

/** "Mia’s", "The Elves’". */
export const possessive = (name: string) => (/s$/i.test(name.trim()) ? `${name}’` : `${name}’s`)

/** A name at the head of a sentence ("the elf" becomes "The elf"). */
const cap = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

export interface HudPinataHandle {
  /** The giver's own hand on the rope, in [-1, 1], as the scene reports it. */
  rope(x: number, y: number): void
}

/**
 * The piñata's cue, on the tag under the star: who does what, the word of the moment, and a row of
 * seven-point stars stamped as the hits land. The row is as long as the star is tough (the room's
 * `hp`, one star per full-power hit), and fills with the damage, so a weak hit may share a star with
 * the next. On the right edge runs the rope: the giver's grip, or for everyone else a marker of
 * where the giver holds it.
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
  const stars = Math.max(5, Math.min(TILT.length, Math.round(p.hp / FULL_HIT)))
  const stamped = Math.min(stars, Math.ceil(share * stars - 1e-6))
  const giver = p.role === 'giver'
  const swinger = p.role === 'recipient'
  const title = p.waitingFor
    ? null
    : p.phase === 'together'
      ? giver ? 'Take the rope.' : swinger ? 'Get ready.' : 'Lights down.'
      : giver ? 'Hold the rope.' : swinger ? 'Swing.' : 'Watch.'
  const hint = p.waitingFor
    ? 'Paused. Nothing is lost.'
    : p.phase === 'together'
      ? 'The star is yours in a moment.'
      : share >= 0.66 && !giver
        ? 'Nearly there.'
        : giver
          ? `Lift it as ${p.demo ? 'they swing on the other screen' : `${p.to} swings`}. Not every time.`
          : swinger ? 'Swipe across the star. It takes about ten good hits.' : 'It takes about ten good hits.'

  return (
    <>
      <div className={giver ? 'ut-ropeline ut-big' : 'ut-ropeline'} aria-hidden="true">
        {giver && <svg className="ut-ar ut-up" viewBox="0 0 14 9"><path d="M2 7.500 7 2l5 5.500" /></svg>}
        <span className="ut-hand" ref={hand}>
          {giver ? (
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 8h12M5 11h12M5 14h12" /></svg>
          ) : (
            (p.from.trim().replace(/^the\s+/i, '')[0] ?? '?').toUpperCase()
          )}
        </span>
        {giver && <svg className="ut-ar ut-down" viewBox="0 0 14 9"><path d="M2 1.500 7 7l5-5.500" /></svg>}
        <small>{giver ? 'Drag the rope' : `${possessive(cap(p.from))} rope`}</small>
      </div>

      <Tag as="section" small className="ut-cue ut-hud" aria-label="Piñata">
        <p className="ut-roles">
          {swinger ? <b>You swing.</b> : `${cap(p.to)} swings.`}{' '}
          {giver ? <b>You hold the rope.</b> : `${cap(p.from)} holds the rope.`}
        </p>
        {p.waitingFor ? (
          <h2 className="ut-hud-title ut-hud-wait" role="status">Waiting for {p.waitingFor} to come back…</h2>
        ) : (
          <h2 className="ut-hud-title">{title}</h2>
        )}
        <div className="ut-stars" role="img" aria-label={`${p.hits} ${p.hits === 1 ? 'hit' : 'hits'}: ${stamped} of ${stars} stars stamped`}>
          {Array.from({ length: stars }, (_, i) => (
            <Star7 key={i} className={i < stamped ? 'ut-star ut-on' : 'ut-star ut-off'} style={i < stamped ? { ['--r' as string]: `${TILT[i]}deg` } : undefined} />
          ))}
        </div>
        <div className="ut-gauge-cap">
          <span>{hint}</span>
          <span><b>{p.hits} {p.hits === 1 ? 'hit' : 'hits'}</b></span>
        </div>
      </Tag>
    </>
  )
}
