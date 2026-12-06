import { useState, type JSX } from 'react'
import type { ClipState } from '../../shared/protocol'
import { MAX_REACTION_FRAMES } from '../camera/reaction'
import { ApiError, postReaction } from '../lib/api'
import { ReactionPlayer } from './ReactionPlayer'

type Phase = 'ask' | 'sending' | 'failed' | 'sent' | 'deleted'

/**
 * The recipient's reaction clip, on their own device, as an instant print: developing while the
 * last of it is still being kept (`frames` null), then playing, with the question under it.
 * Nothing is uploaded unless "Send" is tapped, and the two choices carry the same weight: nothing
 * here moves toward either. `onDone` fires once; on 'deleted' the owner should clear its
 * ReactionBuffer too. `onState` says what the room may know: that the clip is on its way, that it
 * arrived (the server tells the room that itself; here it only ends this page's part), or that
 * sending it failed. Nothing about recording, deciding or deleting.
 */
export function ReactionConsent(p: {
  frames: string[] | null
  from: string
  giftId: string
  onDone(outcome: 'sent' | 'deleted'): void
  onState?(state: ClipState): void
}): JSX.Element {
  const [phase, setPhase] = useState<Phase>('ask')
  const ready = !!p.frames && p.frames.length > 0

  async function send() {
    if (phase === 'sending' || !p.frames) return
    setPhase('sending')
    p.onState?.('sending')
    try {
      await postReaction(p.giftId, p.frames.slice(-MAX_REACTION_FRAMES))
    } catch (e) {
      // 409: it is there already (a second tap after a slow answer).
      if (!(e instanceof ApiError && e.status === 409)) {
        setPhase('failed')
        p.onState?.('none')
        return
      }
    }
    setPhase('sent')
    p.onState?.('sent')
    p.onDone('sent')
  }

  function remove() {
    if (phase === 'sending') return
    setPhase('deleted')
    p.onDone('deleted')
  }

  if (phase === 'deleted') return <p className="ut-consent ut-consent-end" role="status">Deleted. Nothing was uploaded.</p>
  if (phase === 'sent') return <p className="ut-consent ut-consent-end" role="status">Sent to {p.from}.</p>

  return (
    <section className="ut-consent" aria-label="Your reaction clip">
      <div className="ut-sheet-clip">
        <ReactionPlayer frames={ready ? p.frames : null} alt="Your reaction as the gift opened" developing="Your reaction, developing" />
        <div role="status">
          {!ready ? (
            <>
              <h3>Keeping your reaction…</h3>
              <p>Only on this device.</p>
            </>
          ) : phase === 'sending' ? (
            <>
              <h3>Sending to {p.from}…</h3>
              <p>Keep this page open.</p>
            </>
          ) : (
            <>
              <h3>Send your reaction to {p.from}?</h3>
              <p>Three seconds, as it opened. Until you send it, it is only on this device.</p>
            </>
          )}
        </div>
      </div>
      {phase === 'failed' && <p className="ut-consent-err" role="alert">It did not send. Try again.</p>}
      {ready && phase !== 'sending' && (
        <div className="ut-consent-row">
          <button type="button" className="ut-btn-s" onClick={remove}>Delete it</button>
          <button type="button" className="ut-btn-s" onClick={() => void send()}>Send to {p.from}</button>
        </div>
      )}
    </section>
  )
}
