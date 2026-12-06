import { useEffect, useRef, useState, type JSX } from 'react'
import { Link } from 'react-router'
import type { ClipState, Role } from '../../shared/protocol'
import { reactionGif } from '../lib/reactionGif'
import { photoFileName, reactionFileName } from '../lib/saveFile'
import { startFresh } from '../lib/startFresh'
import { roomEvents } from '../net/events'
import { possessive } from './HudPinata'
import { giverClipView } from '../pages/gift/giverClip'
import { ReactionConsent } from './ReactionConsent'
import { ReactionPlayer } from './ReactionPlayer'
import { SaveButton } from './SaveButton'
import { Tag } from './Tag'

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

/** Reactions rise from the row: yours plain, theirs with a brass glow. */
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

/** How long the photo's file waits for the polaroid to load the photo first, at most, in ms. */
const POLAROID_FIRST_MS = 4000

/**
 * Resolves once the page has loaded `url` itself (the polaroid's texture), so asking for it again
 * is answered from the HTTP cache instead of downloading it twice; or after `max` ms regardless.
 */
async function loadedByPage(url: string, max: number): Promise<void> {
  const href = new URL(url, location.href).href
  for (let waited = 0; waited < max; waited += 250) {
    if (performance.getEntriesByName(href).some((e) => (e as PerformanceResourceTiming).responseEnd > 0)) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/** The gift's photo as a file to keep, named for whoever sent it. */
async function photoFile(giftId: string, from: string): Promise<File> {
  const url = `/api/photos/${encodeURIComponent(giftId)}`
  await loadedByPage(url, POLAROID_FIRST_MS)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`The photo did not load (${res.status}).`)
  const blob = await res.blob()
  const type = blob.type || 'image/jpeg'
  return new File([blob], photoFileName(from, type), { type })
}

/**
 * What the tag says once the gift is in the light: when it was opened,
 * the reactions row, and one more thing depending on who is looking. The
 * recipient is asked about their reaction clip (an instant print that develops
 * while the clip is still being kept, then plays it; two equal buttons, nothing
 * uploaded unless they say so); the giver sees a print developing while the
 * clip is on its way, then the clip in it, and can save it as a GIF; the
 * recipient can save the photo;
 * the two of them can wrap one back. Someone only watching gets no reactions
 * row and nothing to save (the moment is theirs), and an invitation to wrap a gift.
 */
export function Reveal(p: {
  role: Role
  from: string
  to: string
  giftId: string
  /** "Opened together at 19:42" or "Opened on 5 December 2026". */
  caption: string
  /** The P.S., when the scene has nowhere to lay the slip (the box): shown here as the slip. */
  note?: string
  onReact(emoji: string): void
  /**
   * The recipient's own clip, still only on this device: null while the last of it is being kept
   * (the print is developing). Stays set (emptied) once they have answered. `onState` is what the
   * room is told: sending, sent, or (a failed send) none.
   */
  consent?: { frames: string[] | null; onDone(outcome: 'sent' | 'deleted'): void; onState?(state: ClipState): void }
  /** The clip the recipient sent, for the giver. */
  clip?: string[] | null
  /** What the room says of the clip: on its way, or there. */
  clipState?: ClipState
  /** The room says the clip is there, but it could not be fetched however often it was asked for. */
  clipLost?: boolean
  /**
   * False from the moment the gift is lit until it has come to rest: only the recipient's print is
   * up then (developing), and the rest of the tag waits.
   */
  settled?: boolean
  /** A demo: nobody real to name or wrap one back for, and nothing is uploaded; every way on is a fresh gift of your own. */
  demo?: boolean
}): JSX.Element {
  const { floats, add } = useFloats()
  const [picked, setPicked] = useState<string>()
  const [answered, setAnswered] = useState(false)
  // While the question about the clip is open it has the floor: the row comes back once it is answered.
  const settled = p.settled !== false
  const asking = !!p.consent && !answered && !p.demo
  const quiet = asking || !settled
  const watching = p.role === 'spectator'
  const clip = p.clip && p.clip.length > 0 ? p.clip : null
  const giverSees = p.role === 'giver' && !p.demo ? giverClipView(p.clipState, clip, p.clipLost) : 'none'
  // The photo is the recipient's to keep (the giver has it already). A demo's is from the elves, whoever had their end.
  // Both files are made ahead of the tap (see SaveButton): the photo comes from the HTTP cache, the polaroid loaded it.
  const photo = p.role === 'recipient' && !quiet &&
    <SaveButton key={p.giftId} label="Save the photo" make={() => photoFile(p.giftId, p.demo ? 'the elves' : p.from)} />
  const back = p.role === 'giver'
    ? `/new?from=${encodeURIComponent(p.from)}&to=${encodeURIComponent(p.to)}`
    : `/new?to=${encodeURIComponent(p.from)}&from=${encodeURIComponent(p.to)}`

  return (
    <section className={settled ? 'ut-reveal' : 'ut-reveal ut-early'} aria-label="The gift is open">
      <div className="ut-floats" aria-hidden="true">
        {floats.map((f) => (
          <span key={f.id} className={f.mine ? 'ut-float' : 'ut-float ut-theirs'} style={{ left: `${f.x}%` }}>{f.emoji}</span>
        ))}
      </div>

      {p.note?.trim() && !quiet && <p className="ut-ps"><b>P.S.</b>{p.note}</p>}
      <Tag small className="ut-cue">
        {!quiet && (photo ? (
          <div className="ut-opened-row">
            <h2 className="ut-opened">{p.caption}</h2>
            {photo}
          </div>
        ) : (
          <h2 className="ut-opened">{p.caption}</h2>
        ))}
        <div className="ut-reacts" role="group" aria-label="React" hidden={quiet || watching}>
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
          // A demo names nobody real and uploads nothing: the print of your own reaction, one calm line about it, and the way to a gift of your own.
          <>
            {p.consent && (
              <div className="ut-sheet ut-sheet-clip ut-demo-clip">
                <ReactionPlayer frames={p.consent.frames} alt="Your reaction as the gift opened" developing="Your reaction, developing" />
                <div role="status">
                  {p.consent.frames ? (
                    <p><b>Your reaction.</b> In a real gift, these 3 seconds go to the giver, and only if you tap Send. Nothing was uploaded.</p>
                  ) : (
                    <>
                      <h3>Keeping your reaction…</h3>
                      <p>Only on this device.</p>
                    </>
                  )}
                </div>
              </div>
            )}
            {settled && (
              <Link className="ut-btn ut-btn-red ut-back" to="/new" onClick={startFresh}>
                Wrap a real one<small>For someone far away. It takes two to open.</small>
              </Link>
            )}
          </>
        ) : p.consent ? (
          <div className="ut-sheet">
            <ReactionConsent
              frames={p.consent.frames}
              from={p.from}
              giftId={p.giftId}
              onState={p.consent.onState}
              onDone={(outcome) => {
                setAnswered(true)
                p.consent?.onDone(outcome)
              }}
            />
            {answered && <Link className="ut-textlink" to={back}>Wrap one back for {p.from}</Link>}
          </div>
        ) : giverSees !== 'none' ? (
          <div className="ut-sheet ut-sheet-clip">
            <ReactionPlayer frames={clip} alt={`${possessive(p.to)} reaction as the gift opened`} developing={`${possessive(p.to)} reaction, on its way`} />
            {clip ? (
              <div>
                <h3>{possessive(p.to)} reaction</h3>
                <p>Three seconds, as it opened.</p>
                <div className="ut-clip-acts">
                  <SaveButton key={p.giftId} label="Save the reaction" make={async () => new File([await reactionGif(clip)], reactionFileName(p.to), { type: 'image/gif' })} />
                  <Link className="ut-textlink" to={back}>Wrap another</Link>
                </div>
              </div>
            ) : (
              <div>
                <h3 role="status">{p.to} is sending you their reaction…</h3>
                <Link className="ut-textlink" to={back}>Wrap another</Link>
              </div>
            )}
          </div>
        ) : watching ? (
          <Link className="ut-btn ut-btn-red ut-back" to="/new" onClick={startFresh}>
            Wrap a gift<small>Some gifts take two to open.</small>
          </Link>
        ) : (
          <Link className="ut-btn ut-btn-red ut-back" to={back}>
            {p.role === 'giver' ? 'Wrap another' : 'Wrap one back'}<small>{p.role === 'giver' ? `For ${p.to}, or someone new.` : `For ${p.from}.`}</small>
          </Link>
        )}
      </Tag>
    </section>
  )
}
