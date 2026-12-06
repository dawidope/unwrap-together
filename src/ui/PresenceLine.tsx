import type { JSX, ReactNode } from 'react'
import { RIBBON_THRESHOLD, clamp01 } from '../../shared/rules'
import { LOOKS } from '../looks'
import { Twine } from './Twine'

const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase()

/** What your own end of the line is called: a demo's recipient is simply "You", so it is said once. */
export function selfName(name: string): string {
  return name.trim().toLowerCase() === 'you' ? 'You' : `${name} (you)`
}

function Chip({ name, waiting }: { name: string; waiting?: boolean }) {
  return <div className={waiting ? 'ut-chip ut-empty' : 'ut-chip'} aria-hidden="true">{initial(name)}</div>
}

/** A small felt hat pinned to the stand-in's frame, so nobody mistakes the elf for a person. */
export function ElfMark(): JSX.Element {
  return (
    <svg className="ut-elf-mark" viewBox="0 0 22 22" aria-hidden="true">
      <path d="M3 17C5 9 10 4 18 3c-2 4-2 9 0 14Z" fill={LOOKS['fir-brass'].paper} />
      <path d="M2.5 17h16" stroke="#FBF6EC" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="18.2" cy="3.2" r="2.3" fill="#D9C08A" />
    </svg>
  )
}

/**
 * One line between two people (spec §7.6, §12): a length of baker's twine between two eyelets. Slack
 * while the partner is away, taut once they arrive; with `tension` it becomes the grip gauge, both ends closing on the knot.
 * During a call the two ends are face windows (`face`), the names move onto the line and `note`
 * says how the call is going under it.
 */
export function PresenceLine(p: {
  you: { name: string; face?: ReactNode }
  /** `portrait` stands in the partner's frame while the elf holds their seat. */
  partner: { name: string; online: boolean; isElf?: boolean; portrait?: ReactNode; face?: ReactNode }
  tension?: { you: number; partner: number }
  note?: ReactNode
}): JSX.Element {
  const { you, partner, tension } = p
  const t = tension && { you: clamp01(tension.you), partner: clamp01(tension.partner) }
  const mark = `${RIBBON_THRESHOLD * 50}%`
  const status = partner.online ? (partner.isElf ? 'standing in' : 'here') : 'not here yet'
  const self = selfName(you.name)
  const label = `${self}, and ${partner.name}, ${status}` +
    (t ? `. Grip: you ${Math.round(t.you * 100)}, ${partner.name} ${Math.round(t.partner * 100)}` : '')
  const faces = !!(you.face && partner.face)

  const line = t ? (
    <div className="ut-gauge">
      <div className="ut-track" />
      <div className="ut-mark" style={{ left: mark }} />
      <div className="ut-mark" style={{ right: mark }} />
      <div className="ut-fill ut-me" style={{ width: `${t.you * 50}%` }} />
      <div className="ut-fill ut-them" style={{ width: `${t.partner * 50}%` }} />
      <div className={t.you >= RIBBON_THRESHOLD && t.partner >= RIBBON_THRESHOLD ? 'ut-knot ut-lit' : 'ut-knot'} />
    </div>
  ) : (
    <div className={partner.online ? 'ut-thread' : 'ut-thread ut-wait'}>
      <Twine stretch viewBox="0 0 100 22" d={partner.online ? 'M0 11Q50 13 100 11' : 'M0 9Q50 26 100 9'} />
    </div>
  )
  const caption = (
    <div className="ut-pair-cap" aria-hidden="true">
      {/* Next to your own (mirrored) window, "You" is enough, and leaves the room to the partner's name. */}
      <span>{faces ? 'You' : self}</span>
      <span>{partner.name}{partner.online ? (partner.isElf ? ', standing in' : '') : ', not here yet'}</span>
    </div>
  )
  // A word is clipped to two lines; a button (Tap to hear) is not, so its whole tap area stays.
  const note = p.note == null || p.note === false ? null : typeof p.note === 'string'
    ? <div className="ut-call-note">{p.note}</div>
    : <div className="ut-call-act">{p.note}</div>

  if (faces) {
    return (
      <div className="ut-line ut-keep" role="group" aria-label={label}>
        <div className="ut-pair ut-faces">
          {you.face}
          <div className="ut-mid">
            {caption}
            {line}
            {note ?? <div className="ut-call-note" />}
          </div>
          {partner.face}
        </div>
      </div>
    )
  }

  return (
    <div className="ut-line" role={note ? 'group' : 'img'} aria-label={label}>
      <div className="ut-pair">
        <Chip name={you.name} />
        {line}
        <div className="ut-chip-wrap">
          {partner.isElf && partner.online && partner.portrait ? partner.portrait : (
            <>
              {partner.isElf && <ElfMark />}
              <Chip name={partner.name} waiting={!partner.online} />
            </>
          )}
        </div>
      </div>
      {caption}
      {/* No faces (no camera on either end), and still a call: the voice, or word of it, under the line. */}
      {note && <div className="ut-solo-note">{note}</div>}
    </div>
  )
}
