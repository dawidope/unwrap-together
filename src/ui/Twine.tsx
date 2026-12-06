import { useImperativeHandle, useRef, type JSX, type Ref } from 'react'

export interface TwineHandle {
  /** Lay the twine along a new path without a render (it may follow something that moves every frame). */
  set(d: string): void
}

/**
 * A length of red-and-white baker's twine along an SVG path: a red strand with white dashes over it.
 * Strokes keep their width whatever the box is stretched to, so `stretch` lets a short path span any width.
 */
export function Twine(p: { d?: string; viewBox?: string; stretch?: boolean; className?: string; ref?: Ref<TwineHandle> }): JSX.Element {
  const a = useRef<SVGPathElement>(null)
  const b = useRef<SVGPathElement>(null)
  useImperativeHandle(p.ref, () => ({
    set(d) {
      a.current?.setAttribute('d', d)
      b.current?.setAttribute('d', d)
    },
  }), [])
  return (
    <svg className={p.className ? `ut-twine ${p.className}` : 'ut-twine'} viewBox={p.viewBox} preserveAspectRatio={p.stretch ? 'none' : undefined} aria-hidden="true">
      <path ref={a} className="ut-twine-a" d={p.d} />
      <path ref={b} className="ut-twine-b" d={p.d} />
    </svg>
  )
}
