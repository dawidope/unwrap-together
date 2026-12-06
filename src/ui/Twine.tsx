import { useImperativeHandle, useRef, type JSX, type Ref } from 'react'

export interface TwineHandle {
  /** Lay the twine along a new path without a render (it may follow something that moves every frame). */
  set(d: string): void
}

/**
 * A length of red-and-white baker's twine along an SVG path: a red strand with white dashes over it,
 * a darker edge under it and a thin light along it, so it reads as a round cord.
 * Strokes keep their width whatever the box is stretched to, so `stretch` lets a short path span any width.
 */
export function Twine(p: { d?: string; viewBox?: string; stretch?: boolean; className?: string; ref?: Ref<TwineHandle> }): JSX.Element {
  const svg = useRef<SVGSVGElement>(null)
  useImperativeHandle(p.ref, () => ({
    set(d) {
      const paths = svg.current?.children
      if (paths) for (let i = 0; i < paths.length; i++) paths[i].setAttribute('d', d)
    },
  }), [])
  return (
    <svg ref={svg} className={p.className ? `ut-twine ${p.className}` : 'ut-twine'} viewBox={p.viewBox} preserveAspectRatio={p.stretch ? 'none' : undefined} aria-hidden="true">
      <path className="ut-twine-e" d={p.d} />
      <path className="ut-twine-a" d={p.d} />
      <path className="ut-twine-b" d={p.d} />
      <path className="ut-twine-c" d={p.d} />
    </svg>
  )
}
