import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react'
import { BoxArt } from '../ui/SetArt'

// The studio and three.js come after the headline has painted.
const LandingStage = lazy(() => import('./LandingStage'))

/** The condition under which theme.css lays the tag to the left of the gift; the scene frames the gift to match. */
export const BESIDE = '(min-width:1080px) and (orientation:landscape)'

function useBeside(): boolean {
  const [beside, setBeside] = useState(() => matchMedia(BESIDE).matches)
  useEffect(() => {
    const query = matchMedia(BESIDE)
    const sync = () => setBeside(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])
  return beside
}

/** How many px of the first screen's bottom the tag covers (it is the bottom sheet on a phone), so the scene can keep the gift above it. */
function useTagReserve(hero: { current: HTMLElement | null }): number {
  const [reserve, setReserve] = useState(0)
  useEffect(() => {
    const screen = hero.current?.parentElement
    const tag = screen?.querySelector('.ut-land-tag')
    if (!screen || !tag) return
    const measure = () => setReserve(Math.max(0, Math.round(screen.getBoundingClientRect().bottom - tag.getBoundingClientRect().top)))
    measure()
    const sized = new ResizeObserver(measure)
    sized.observe(screen)
    sized.observe(tag)
    return () => sized.disconnect()
  }, [hero])
  return reserve
}

/** The drawn box, for a browser that cannot give us WebGL. */
function StillLife() {
  return (
    <div className="ut-hero-obj">
      <BoxArt viewBox="40 150 360 320" />
    </div>
  )
}

/** If the live studio cannot start, the drawing takes its place and the page carries on. */
class OrStill extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <StillLife /> : this.props.children
  }
}

/**
 * The landing's subject: the gift on the sheet of wrapping paper, under one soft key light, turning slowly.
 *
 * `.ut-hero` is the full-bleed layer behind the landing's first screen; `.ut-hero-stage` places the
 * live studio so its subject sits above the tag on phones and right of it on desktop. The CSS
 * backdrop stays underneath, so the page has its light before the canvas arrives.
 * Needs <SetArtDefs /> mounted on the page (for the fallback drawing).
 */
export function LandingHero() {
  // Once the studio draws its own backdrop, the CSS one steps back: outside the canvas the page is
  // the plain paper colour, which is exactly what the canvas fades to at its border.
  const [live, setLive] = useState(false)
  const beside = useBeside()
  const hero = useRef<HTMLDivElement>(null)
  const reserve = useTagReserve(hero)
  return (
    <div ref={hero} className={live ? 'ut-hero ut-live' : 'ut-hero'} aria-hidden="true">
      <div className="ut-hero-drop" />
      <OrStill>
        <Suspense fallback={null}>
          <div className="ut-hero-stage"><LandingStage layout={beside ? 'beside' : 'above'} reserveBottom={beside ? undefined : reserve} onReady={() => setLive(true)} /></div>
        </Suspense>
      </OrStill>
    </div>
  )
}
