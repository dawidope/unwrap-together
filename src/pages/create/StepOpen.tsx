import type { LookId, Mode } from '../../../shared/protocol'
import { BoxArt, LOOKS, PinataArt } from '../../ui/SetArt'

/** Step 2, "How should it open?": two catalogue plates, the posadas note, the look chooser. */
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
      <h1 className="ut-h-step">How should it <em>open?</em></h1>

      <div className="ut-plates" role="radiogroup" aria-label="How the gift opens">
        <button type="button" role="radio" aria-checked={!pinata} className={pinata ? 'ut-plate' : 'ut-plate ut-sel'} onClick={() => p.onMode('box')}>
          <span className="ut-num">I</span><span className="ut-proof" aria-hidden="true">✓</span>
          <div className="ut-pic ut-set-day"><BoxArt viewBox="45 150 300 375" slice look={p.look} /></div>
          <h3>The Box</h3>
          <p>You both pull the ribbon. {name} peels the paper while you watch.</p>
        </button>
        <button type="button" role="radio" aria-checked={pinata} className={pinata ? 'ut-plate ut-eve ut-sel' : 'ut-plate ut-eve'} onClick={() => p.onMode('pinata')}>
          <span className="ut-num">II</span><span className="ut-proof" aria-hidden="true">✓</span>
          <div className="ut-pic ut-set-eve"><PinataArt viewBox="15 30 360 450" slice look={p.look} /></div>
          <h3>The Piñata</h3>
          <p>You hold the rope. {name} swings until the star bursts.</p>
        </button>
      </div>

      <p className="ut-origin">
        The seven-pointed star comes from Las Posadas, the nine evenings before Christmas in Mexico.
        It is broken together and the sweets are for everyone.
      </p>

      <div className="ut-looks-block">
        <span className="ut-lab">{pinata ? 'The star’s colour' : 'Paper & ribbon'}</span>
        <div className={pinata ? 'ut-looks ut-eve' : 'ut-looks'} role="radiogroup" aria-label={pinata ? 'The star’s colour' : 'Paper and ribbon'}>
          {LOOKS.map((l) => (
            <button key={l.id} type="button" role="radio" aria-checked={l.id === p.look}
              className={l.id === p.look ? 'ut-look ut-sel' : 'ut-look'} onClick={() => p.onLook(l.id)}>
              {pinata ? <PinataArt viewBox="30 85 330 330" look={l.id} /> : <BoxArt viewBox="55 185 280 280" look={l.id} />}
              {l.label}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
