import { useEffect, useRef, type JSX } from 'react'
import { BESIDE } from './landingLayout'

/**
 * The landing's tag hangs from the top of the screen on its own twine, where it lies beside the
 * gift. The twine is drawn in theme.css, as part of the tag (so the two swing as one when the page
 * arrives); what CSS cannot know is how far below the top of the screen the eyelet is. This
 * measures it and hands it to the tag as `--hang`, in px: the length of the twine, and the point
 * the tag swings about.
 *
 * On a phone the tag is the sheet at the bottom, under the gift: a twine to the top of the screen
 * would run across the gift, so there the tag keeps only the loop through its eyelet, and nothing
 * is measured. The gift and its bow are tied to nothing.
 */
export function LandingTwine(): JSX.Element {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const screen = box.current?.parentElement
    const tag = screen?.querySelector<HTMLElement>('.ut-land-tag')
    const eyelet = tag?.querySelector<HTMLElement>('.ut-eyelet')
    if (!screen || !tag || !eyelet) return
    const beside = matchMedia(BESIDE)
    const measure = () => {
      if (!beside.matches) return tag.style.removeProperty('--hang')
      // Places in the layout, before any turn or swing of the tag: the swing must not change its own length.
      const hang = tag.offsetTop + eyelet.offsetTop + eyelet.offsetHeight / 2
      tag.style.setProperty('--hang', `${Math.round(hang)}px`)
    }
    measure()
    const sized = new ResizeObserver(measure)
    sized.observe(screen)
    sized.observe(tag)
    beside.addEventListener('change', measure)
    return () => {
      sized.disconnect()
      beside.removeEventListener('change', measure)
      tag.style.removeProperty('--hang')
    }
  }, [])

  return <div ref={box} className="ut-land-twine" aria-hidden="true" />
}
