import type { LookId, Mode } from '../../../shared/protocol'
import { BoxArt, LOOKS, PinataArt } from '../../ui/SetArt'

/** Step 2, "How should it open?": two catalogue plates, the posadas note, the paper chooser. */
export function StepOpen(p: {
  to: string
  mode: Mode
  look: LookId
  onMode(mode: Mode): void
  onLook(look: LookId): void
}) {
  const name = p.to.trim() || 'They'
  const pinata = p.mode === 'pinata'

  return (
    <>
      <h1 className="h-step">How should it <em>open?</em></h1>

      <div className="plates" role="radiogroup" aria-label="How the gift opens">
        <button type="button" role="radio" aria-checked={!pinata} className={pinata ? 'plate' : 'plate sel'} onClick={() => p.onMode('box')}>
          <span className="num">I</span><span className="proof" aria-hidden="true">✓</span>
          <div className="pic set-day"><BoxArt viewBox="45 150 300 375" slice look={p.look} /></div>
          <h3>The Box</h3>
          <p>You both pull the ribbon. {name} peels the paper while you watch.</p>
        </button>
        <button type="button" role="radio" aria-checked={pinata} className={pinata ? 'plate eve sel' : 'plate eve'} onClick={() => p.onMode('pinata')}>
          <span className="num">II</span><span className="proof" aria-hidden="true">✓</span>
          <div className="pic set-eve"><PinataArt viewBox="15 30 360 450" slice /></div>
          <h3>The Piñata</h3>
          <p>You hold the rope. {name} swings until the star bursts.</p>
        </button>
      </div>

      <p className="origin">
        The seven-pointed star comes from Las Posadas, the nine evenings before Christmas in Mexico.
        It is broken together and the sweets are for everyone.
      </p>

      <div className="looks-block">
        <span className="lab">{pinata ? 'Paper & ribbon · the star wears its own crepe' : 'Paper & ribbon'}</span>
        <div className={pinata ? 'looks off' : 'looks'} role="radiogroup" aria-label="Paper and ribbon" aria-disabled={pinata}>
          {LOOKS.map((l) => (
            <button key={l.id} type="button" role="radio" aria-checked={l.id === p.look} disabled={pinata}
              className={l.id === p.look ? 'look sel' : 'look'} onClick={() => p.onLook(l.id)}>
              <BoxArt viewBox="55 185 280 280" look={l.id} />
              {l.label}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
