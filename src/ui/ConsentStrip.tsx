import { useState, type JSX } from 'react'
import { MAX_REACTION_FRAMES, sampleEvenly } from '../camera/reaction'
import { ApiError, postReaction } from '../lib/api'

type Phase = 'ask' | 'sending' | 'failed' | 'sent' | 'deleted'

/**
 * The reaction clip, waiting on the recipient's device as a contact strip. Nothing is uploaded unless
 * "Send" is tapped, and the two choices carry the same weight: nothing here moves toward either.
 * `onDone` fires once; on 'deleted' the owner should clear its ReactionBuffer too.
 */
export function ConsentStrip(p: {
  frames: string[]
  from: string
  giftId: string
  onDone(outcome: 'sent' | 'deleted'): void
}): JSX.Element {
  const [phase, setPhase] = useState<Phase>('ask')
  const [clip, setClip] = useState(() => p.frames.slice(-MAX_REACTION_FRAMES))

  async function send() {
    if (phase === 'sending') return
    setPhase('sending')
    try {
      await postReaction(p.giftId, clip)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) { setPhase('failed'); return }
    }
    setPhase('sent')
    p.onDone('sent')
  }

  function remove() {
    if (phase === 'sending') return
    setClip([])
    setPhase('deleted')
    p.onDone('deleted')
  }

  if (phase === 'deleted') return <p className="ut-consent ut-consent-end" role="status">Deleted. Nothing was uploaded.</p>

  return (
    <section className="ut-consent" aria-label="Your reaction clip">
      <ol className="ut-strip">
        {sampleEvenly(clip, 6).map(({ index, frame }) => (
          <li key={index}>
            <img src={frame} alt="" />
            <span className="ut-mono" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          </li>
        ))}
      </ol>
      {phase === 'sent' ? (
        <p className="ut-consent-end" role="status">Sent.</p>
      ) : (
        <>
          <h3>Send your reaction to {p.from}?</h3>
          <p>These 3 seconds were recorded as it opened. Right now they exist only on this device.</p>
          {phase === 'failed' && <p className="ut-consent-err" role="alert">Couldn’t send — try again.</p>}
          <div className="ut-consent-row">
            <button type="button" className="ut-btn-s" disabled={phase === 'sending'} onClick={remove}>Delete it</button>
            <button type="button" className="ut-btn-s" disabled={phase === 'sending'} onClick={() => void send()}>
              {phase === 'sending' ? 'Sending…' : `Send to ${p.from}`}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
