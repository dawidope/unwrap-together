import { useEffect, useRef, type JSX } from 'react'
import { DRAWN_BOW, bowSource } from '../ui/bowAnchor'
import { Twine, type TwineHandle } from '../ui/Twine'

/**
 * The twine of the landing: from the eyelet of the tag to the bow on the gift. It is laid over the
 * first screen and finds its two ends itself: the tag's eyelet in the page, and the bow from the 3D
 * scene (see `bowAnchor`), so it stays tied while the gift turns and the window is resized.
 */
export function LandingTwine(): JSX.Element {
  const twine = useRef<TwineHandle>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = box.current?.parentElement
    if (!root) return
    let raf = 0
    const lay = () => {
      raf = 0
      const eyelet = root.querySelector('.ut-land-tag .ut-eyelet')
      const canvas = root.querySelector('.ut-hero-stage canvas')
      const drawn = canvas ? null : root.querySelector('.ut-hero-obj')
      const subject = canvas ?? drawn
      if (!eyelet || !subject) return twine.current?.set('')
      const o = root.getBoundingClientRect()
      const e = eyelet.getBoundingClientRect()
      const c = subject.getBoundingClientRect()
      const bow = canvas ? bowSource.get() : undefined
      if (bow && !bow.visible) return twine.current?.set('')
      const sx = e.left + e.width / 2 - o.left
      const sy = e.top + e.height / 2 - o.top
      const ex = c.left - o.left + (bow ? bow.x : c.width * DRAWN_BOW.x)
      const ey = c.top - o.top + (bow ? bow.y : c.height * DRAWN_BOW.y)
      const dx = ex - sx
      const n = (v: number) => v.toFixed(1)
      // Tag beside the gift: up and over, down onto the bow. Tag under the gift: round its left side.
      const d = Math.abs(dx) > 160
        ? `M${n(sx)} ${n(sy)}C${n(sx + dx * 0.02)} ${n(sy - 150)} ${n(ex - dx * 0.14)} ${n(ey - 360)} ${n(ex)} ${n(ey)}`
        : `M${n(sx)} ${n(sy)}C${n(sx - o.width * 0.62)} ${n(sy - 20)} ${n(ex - o.width * 0.55)} ${n(ey - 130)} ${n(ex)} ${n(ey)}`
      twine.current?.set(d)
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
    // The canvas arrives after the first paint, and the tag settles when its fonts do.
    const grown = new MutationObserver(ask)
    grown.observe(root, { childList: true, subtree: true })
    void document.fonts?.ready.then(ask)
    window.addEventListener('resize', ask)
    const off = bowSource.subscribe(ask)
    return () => {
      cancelAnimationFrame(raf)
      sized.disconnect()
      grown.disconnect()
      window.removeEventListener('resize', ask)
      off()
    }
  }, [])

  return (
    <div ref={box} className="ut-land-twine" aria-hidden="true">
      <Twine ref={twine} />
    </div>
  )
}
