import { BoxArt } from '../ui/SetArt'

/**
 * The landing's subject: the gift on the seamless backdrop, under one soft key light.
 *
 * This is a still stand-in. Its body will be swapped for the live studio `Stage` with a slowly
 * turning wrapped box; keep the outer `.ut-hero` element (full-bleed layer behind the landing's
 * first screen) and the subject where `.ut-hero-obj` puts it: low centre on phones, right of the
 * headline on desktop. Needs <SetArtDefs /> mounted on the page.
 */
export function LandingHero() {
  return (
    <div className="ut-hero" aria-hidden="true">
      <div className="ut-hero-drop" />
      <div className="ut-hero-obj">
        <BoxArt viewBox="40 150 360 320" />
        <div className="ut-crop" />
        <span className="ut-hero-cap ut-mono">Plate I · Bone paper, cinnabar satin</span>
      </div>
    </div>
  )
}
