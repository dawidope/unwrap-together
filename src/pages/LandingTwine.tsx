import { useEffect, useRef, type JSX } from 'react'
import { tagAnchor } from '../scene/anchors'
import { BESIDE } from './landingLayout'

/**
 * The twine of the landing runs from the eyelet of the tag to the bow on the gift. The twine itself
 * is in the 3D scene (`scene/twine/TagTwine`), so it is lit, hangs and is hidden by the bow like
 * everything else there; this tells the scene where the tag's eyelet is on the canvas (`tagAnchor`, as shares of it),
 * and keeps telling it as the tag settles and the window is resized.
 *
 * Only where the tag lies beside the gift. On a phone the tag is the bottom sheet, straight under
 * the gift: a string from the top of the box to there would hang across its face, so there is none,
 * and the tag keeps just the loop tied through its eyelet (drawn in theme.css).
 */
export function LandingTwine(): JSX.Element {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = box.current?.parentElement
    if (!root) return
    const beside = matchMedia(BESIDE)
    let raf = 0
    const lay = () => {
      raf = 0
      const eyelet = root.querySelector('.ut-land-tag .ut-eyelet')
      const canvas = root.querySelector('.ut-hero-stage canvas')
      if (!eyelet || !canvas || !beside.matches) return tagAnchor.set(0, 0, false)
      const e = eyelet.getBoundingClientRect()
      const c = canvas.getBoundingClientRect()
      if (!c.width || !c.height) return tagAnchor.set(0, 0, false)
      // As shares of the canvas, so the scene need not agree with the page about its size this very frame.
      tagAnchor.set((e.left + e.width / 2 - c.left) / c.width, (e.top + e.height / 2 - c.top) / c.height, true)
    }
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(lay)
    }
    ask()
    const sized = new ResizeObserver(ask)
    sized.observe(root)
    // The tag is centred beside the gift: when its own height changes, its eyelet moves.
    const tag = root.querySelector('.ut-land-tag')
    if (tag) sized.observe(tag)
    // The canvas arrives after the first paint, and the tag settles when its fonts do and its entrance has played.
    const grown = new MutationObserver(ask)
    grown.observe(root, { childList: true, subtree: true })
    void document.fonts?.ready.then(ask)
    tag?.addEventListener('animationend', ask)
    window.addEventListener('resize', ask)
    beside.addEventListener('change', ask)
    return () => {
      cancelAnimationFrame(raf)
      sized.disconnect()
      grown.disconnect()
      tag?.removeEventListener('animationend', ask)
      window.removeEventListener('resize', ask)
      beside.removeEventListener('change', ask)
      tagAnchor.set(0, 0, false)
    }
  }, [])

  return <div ref={box} className="ut-land-twine" aria-hidden="true" />
}
