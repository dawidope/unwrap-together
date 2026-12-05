import type { JSX, ReactNode } from 'react'
import { RIBBON_THRESHOLD, clamp01 } from '../../shared/rules'
import { LOOKS } from '../looks'
import { FrameBubble } from './FrameBubble'

interface Person { name: string; frame?: Blob }

const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase()

function Chip({ person, waiting, mirrored }: { person: Person; waiting?: boolean; mirrored?: boolean }) {
  if (waiting) return <div className="ut-chip ut-empty" aria-hidden="true">{initial(person.name)}</div>
  if (person.frame) return <FrameBubble frame={person.frame} live mirrored={mirrored} label={person.name} />
  return <div className="ut-chip" aria-hidden="true">{initial(person.name)}</div>
}

/** A small felt hat pinned to the stand-in's frame, so nobody mistakes the elf for a person. */
function ElfMark() {
  return (
    <svg className="ut-elf-mark" viewBox="0 0 22 22" aria-hidden="true">
      <path d="M3 17C5 9 10 4 18 3c-2 4-2 9 0 14Z" fill={LOOKS['fir-brass'].paper} />
      <path d="M2.5 17h16" stroke="#EFEAE0" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="18.2" cy="3.2" r="2.3" fill="#D9B878" />
    </svg>
  )
}

/**
 * Spec §7.6, idea 1: one line between two people. Dashed while the partner is away,
 * solid once they arrive; with `tension` it becomes the grip gauge, both ends closing on the knot.
 */
export function PresenceLine(p: {
  you: { name: string; frame?: Blob }
  /** `portrait` stands in the partner's frame while the elf holds their seat. */
  partner: { name: string; online: boolean; frame?: Blob; isElf?: boolean; portrait?: ReactNode }
  tension?: { you: number; partner: number }
}): JSX.Element {
  const { you, partner, tension } = p
  const t = tension && { you: clamp01(tension.you), partner: clamp01(tension.partner) }
  const mark = `${RIBBON_THRESHOLD * 50}%`
  const status = partner.online ? (partner.isElf ? 'stand-in' : 'here') : 'not here yet'
  // A demo's recipient is simply called "You": say it once.
  const self = you.name.trim().toLowerCase() === 'you' ? 'You' : `${you.name} · you`
  const label = `${self.replace(' ·', ',')}, and ${partner.name}, ${status}` +
    (t ? `. Grip: you ${Math.round(t.you * 100)}, ${partner.name} ${Math.round(t.partner * 100)}` : '')

  return (
    <div role="img" aria-label={label}>
      <div className="ut-pair">
        <Chip person={you} mirrored />
        {t ? (
          <div className="ut-gauge">
            <div className="ut-track" />
            <div className="ut-mark" style={{ left: mark }} />
            <div className="ut-mark" style={{ right: mark }} />
            <div className="ut-fill ut-me" style={{ width: `${t.you * 50}%` }} />
            <div className="ut-fill ut-them" style={{ width: `${t.partner * 50}%` }} />
            <div className={t.you >= RIBBON_THRESHOLD && t.partner >= RIBBON_THRESHOLD ? 'ut-knot ut-lit' : 'ut-knot'} />
          </div>
        ) : (
          <div className={partner.online ? 'ut-thread' : 'ut-thread ut-wait'} />
        )}
        <div className="ut-chip-wrap">
          {partner.isElf && partner.online && partner.portrait ? partner.portrait : (
            <>
              {partner.isElf && <ElfMark />}
              <Chip person={partner} waiting={!partner.online} />
            </>
          )}
        </div>
      </div>
      <div className="ut-pair-cap ut-mono" aria-hidden="true">
        <span>{self}</span>
        <span>{partner.name}{partner.online ? (partner.isElf ? ' · stand-in' : '') : ' · not here yet'}</span>
      </div>
    </div>
  )
}
