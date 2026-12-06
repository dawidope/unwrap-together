import { useFrame } from '@react-three/fiber'
import { useRef, type RefObject } from 'react'
import { hexToRgb, undevelop, type Rgb } from './agx'
import type { DevelopEffect } from './DevelopEffect'
import { sceneTheme, type Backdrop, type SetId } from './theme'

/** CSS custom property that follows the colour at the canvas border. */
export const EDGE_VAR = '--stage-edge'

interface Stops {
  core: Rgb
  mid: Rgb
  edge: Rgb
}

// The theme's hex colours, parsed once.
const parse = (b: Backdrop): Stops => ({
  core: hexToRgb(b.core),
  mid: hexToRgb(b.mid),
  edge: hexToRgb(b.edge),
})
const stops = {
  day: { lit: parse(sceneTheme.day.lit), dimmed: parse(sceneTheme.day.dimmed) },
  evening: { lit: parse(sceneTheme.evening.lit), dimmed: parse(sceneTheme.evening.dimmed) },
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerpRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
]
/** The border colour is kept on whole 8-bit steps so the canvas and the CSS agree exactly. */
const snap = (c: Rgb): Rgb => [
  Math.round(c[0] * 255) / 255,
  Math.round(c[1] * 255) / 255,
  Math.round(c[2] * 255) / 255,
]
const css = (c: Rgb) =>
  `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`

/** The colour of the canvas border, and so of the page, for a set and a dim level. */
export function edgeColor(set: SetId, dim: number): string {
  return css(snap(lerpRgb(stops[set].lit.edge, stops[set].dimmed.edge, dim)))
}

/**
 * The seamless paper backdrop. It has no horizon because it has no geometry:
 * it is a pool of light described in screen space, handed to the develop
 * effect as scene light, so the composition holds at any aspect ratio and the
 * border of the canvas always lands on the page colour.
 *
 * This component keeps that description in step with the set and the dim
 * level, and publishes the border colour as the CSS custom property
 * `--stage-edge`.
 */
export function Cyclorama(p: {
  set: SetId
  dim: RefObject<number>
  develop: DevelopEffect
  /** How far the pool of light is moved from its usual place, as shares of the canvas: it follows the subject. */
  shift: RefObject<[number, number]>
}) {
  const last = useRef({ set: '', dim: -1, width: 0, height: 0, sx: 0, sy: 0, develop: null as DevelopEffect | null })

  useFrame(({ size }) => {
    const t = p.dim.current
    const was = last.current
    if (
      was.set === p.set &&
      was.dim === t &&
      was.width === size.width &&
      was.height === size.height &&
      was.sx === p.shift.current[0] &&
      was.sy === p.shift.current[1] &&
      was.develop === p.develop
    ) {
      return
    }
    was.set = p.set
    was.dim = t
    was.width = size.width
    was.height = size.height
    was.sx = p.shift.current[0]
    was.sy = p.shift.current[1]
    was.develop = p.develop

    const a = sceneTheme[p.set].lit
    const b = sceneTheme[p.set].dimmed
    const from = stops[p.set].lit
    const to = stops[p.set].dimmed
    const edge = snap(lerpRgb(from.edge, to.edge, t))
    const { saturation } = sceneTheme

    // The radii are fractions of width and height, tuned for a phone. On a
    // wide screen the pool would stretch into a flat band, so cap its width.
    const ry = lerp(a.radius[1], b.radius[1], t) * size.height
    const rx = Math.min(lerp(a.radius[0], b.radius[0], t) * size.width, ry * 1.9)

    p.develop.setBackdrop({
      core: undevelop(lerpRgb(from.core, to.core, t), saturation),
      mid: undevelop(lerpRgb(from.mid, to.mid, t), saturation),
      paper: undevelop(edge, saturation),
      midAt: lerp(a.midAt, b.midAt, t),
      centre: [lerp(a.centre[0], b.centre[0], t) + was.sx, lerp(a.centre[1], b.centre[1], t) + was.sy],
      radius: [rx / size.width, ry / size.height],
    })

    document.documentElement.style.setProperty(EDGE_VAR, css(edge))
  })

  return null
}
