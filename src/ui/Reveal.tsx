import { useEffect, useRef, useState, type JSX } from 'react'
import { Link } from 'react-router'
import type { Role } from '../../shared/protocol'
import { startFresh } from '../lib/startFresh'
import { roomEvents } from '../net/events'
import { ConsentStrip } from './ConsentStrip'
import { possessive } from './HudPinata'
import { ReactionPlayer } from './ReactionPlayer'

const EMOJI: readonly { emoji: string; label: string }[] = [
  { emoji: '❤️', label: 'Love' },
  { emoji: '😂', label: 'Laughing' },
  { emoji: '😭', label: 'Crying' },
  { emoji: '🤗', label: 'Hug' },
  { emoji: '😮', label: 'Wow' },
]
/** How long a reaction floats before it is gone, in ms (matches the `rise` animation). */
const FLOAT_MS = 2600

interface Float { id: number; emoji: string; x: number; mine: boolean }

/** Reactions rise from the row: yours in ink, theirs ringed in brass. */
function useFloats(): { floats: Float[]; add(emoji: string, mine: boolean): void } {
  const [floats, setFloats] = useState<Float[]>([])
  const next = useRef(0)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())

  const add = (emoji: string, mine: boolean) => {
    const id = next.current++
    setFloats((f) => [...f.slice(-11), { id, emoji, x: 8 + Math.random() * 84, mine }])
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      setFloats((f) => f.filter((x) => x.id !== id))
    }, FLOAT_MS)
    timers.current.add(timer)
  }

  useEffect(() => {
    const held = timers.current
    const off = roomEvents.on((e) => {
      if (e.t === 'react') add(e.emoji, false)
    })
    return () => {
      off()
      held.forEach(clearTimeout)
    }
  }, [])

  return { floats, add }
}

/**
 * What stands under the gift once it is in the light: when it was opened,
 * the reactions row, and one more thing depending on who is looking. The
 * recipient is asked about their reaction clip (a contact strip, two equal
 * buttons, nothing uploaded unless they say so); the giver is shown the clip
 * if one was sent; the two of them can wrap one back. Someone only watching
 * gets no reactions row (the moment is theirs) and an invitation to wrap a gift.
 */
export function Reveal(p: {
  role: Role
  from: string
  to: string
  giftId: string
  /** "Opened together · 19:42" or "Opened on 5 December 2026". */
  caption: string
  /** The P.S., when the scene has nowhere to lay the slip (the box): shown here as the slip. */
  note?: string
  onReact(emoji: string): void
  /** The recipient's own clip, still only on this device. Stays set (emptied) once they have answered. */
  consent?: { frames: string[]; onDone(outcome: 'sent' | 'deleted'): void }
  /** The clip the recipient sent, for the giver. */
  clip?: string[] | null
  /** A demo: nobody real to name or wrap one back for, and nothing is uploaded; every way on is a fresh gift of your own. */
  demo?: boolean
}): JSX.Element {
  const { floats, add } = useFloats()
  const [picked, setPicked] = useState<string>()
  const [answered, setAnswered] = useState(false)
  // While the question about the clip is open it has the floor: the row comes back once it is answered.
  const asking = !!p.consent && !answered && !p.demo
  const watching = p.role === 'spectator'
  const back = p.role === 'giver'
    ? `/new?from=${encodeURIComponent(p.from)}&to=${encodeURIComponent(p.to)}`
    : `/new?to=${encodeURIComponent(p.from)}&from=${encodeURIComponent(p.to)}`

  return (
    <section className="ut-reveal" aria-label="The gift is open">
      <div className="ut-floats" aria-hidden="true">
        {floats.map((f) => (
          <span key={f.id} className={f.mine ? 'ut-float' : 'ut-float ut-theirs'} style={{ left: `${f.x}%` }}>{f.emoji}</span>
        ))}
      </div>

      {p.note?.trim() && !asking && <p className="ut-ps"><b>P.S.</b>{p.note}</p>}
      {!asking && <p className="ut-opened ut-mono">{p.caption}</p>}
      <div className="ut-reacts" role="group" aria-label="React" hidden={asking || watching}>
        {EMOJI.map(({ emoji, label }) => (
          <button
            key={emoji}
            type="button"
            aria-label={label}
            className={picked === emoji ? 'ut-on' : undefined}
            onClick={() => {
              setPicked(emoji)
              add(emoji, true)
              p.onReact(emoji)
            }}
          >
            {emoji}
          </button>
        ))}
      </div>

      {p.demo ? (
        // A demo names nobody real and uploads nothing: one calm line about the clip, and the way to a gift of your own.
        <>
          {p.consent && (
            <p className="ut-demo-clip" role="note">
              In a real gift, these 3 seconds go to the giver — only if you tap Send. Nothing was uploaded.
            </p>
          )}
          <Link className="ut-btn ut-btn-line ut-back" to="/new" onClick={startFresh}>
            <span>Wrap a real one<small>for someone far away · it takes two to open</small></span>
            <span className="ut-arrow">→</span>
          </Link>
        </>
      ) : p.consent ? (
        <div className="ut-sheet">
          <ConsentStrip
            frames={p.consent.frames}
            from={p.from}
            giftId={p.giftId}
            onDone={(outcome) => {
              setAnswered(true)
              p.consent?.onDone(outcome)
            }}
          />
          {answered && <Link className="ut-textlink" to={back}><span>Wrap one back for {p.from} →</span></Link>}
        </div>
      ) : p.clip && p.clip.length > 0 ? (
        <div className="ut-sheet ut-sheet-clip">
          <ReactionPlayer frames={p.clip} />
          <div>
            <h3>{possessive(p.to)} reaction</h3>
            <p>Three seconds, as it opened. {p.to} chose to send them to you.</p>
            <Link className="ut-textlink" to={back}><span>Wrap another →</span></Link>
          </div>
        </div>
      ) : watching ? (
        <Link className="ut-btn ut-btn-line ut-back" to="/new" onClick={startFresh}>
          <span>Wrap a gift<small>some gifts take two to open</small></span>
          <span className="ut-arrow">→</span>
        </Link>
      ) : (
        <Link className="ut-btn ut-btn-line ut-back" to={back}>
          <span>{p.role === 'giver' ? 'Wrap another' : 'Wrap one back'}<small>{p.role === 'giver' ? `for ${p.to}, or someone new` : `for ${p.from}`}</small></span>
          <span className="ut-arrow">→</span>
        </Link>
      )}
    </section>
  )
}
