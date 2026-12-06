import { hexToRgb, type Rgb } from '../agx'
import type { SetId } from '../theme'

/** One fairy light far behind the subject, as the lens draws it: a disc of light. */
export interface BokehLight {
  /** Centre and radius, in units of the short side of the canvas, from the top left. */
  x: number
  y: number
  r: number
  /** 0..1: sets its twinkle apart from the others'. */
  phase: number
  /** Its light at full level, scene-linear. */
  tint: Rgb
  /** The warmer light it takes when the gift is in the light. */
  warm: Rgb
  /** 0..1: lights of low rank are the first to come on and the last to go out. */
  rank: number
}

/** A small repeatable generator: the lights hang in the same places on both screens, every time. */
function mulberry(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const linear = (hex: string): Rgb => {
  const [r, g, b] = hexToRgb(hex)
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)]
}

/**
 * The colours of the string: mostly the warm white of the light under the lid, with a few amber,
 * brass and cinnabar bulbs. No greens, no blues: it is one string of warm lights, not a rainbow.
 */
const BULBS: readonly { tint: Rgb; share: number }[] = [
  { tint: linear('#FFD9A0'), share: 0.5 },
  { tint: linear('#FFB964'), share: 0.2 },
  { tint: linear('#E2B56A'), share: 0.14 },
  { tint: linear('#D9472C'), share: 0.16 },
]
/** What every bulb leans towards at the reveal: candle light. */
const CANDLE = linear('#FFC27A')

/** How bright a bulb of middling size is at full level, scene-linear. */
const BRIGHTNESS = 0.5

/**
 * Hangs `count` lights on two loosely draped strings across the backdrop, out of focus.
 *
 * They stay off the phone's caption bands: on a tall canvas the strings hang in the upper part of
 * the band between the header (`top` px) and the caption strip (`bottom` px), beside and above the
 * subject, which hides the ones straight behind it.
 */
export function layoutBokeh(
  width: number,
  height: number,
  count: number,
  reserved: { top: number; bottom: number },
): BokehLight[] {
  const random = mulberry(20261224)
  const short = Math.min(width, height)
  const tall = height > width
  // The band the strings hang in, in px from the top.
  const from = tall ? reserved.top : height * 0.08
  const to = tall ? height - reserved.bottom : height * 0.92
  const band = to - from
  // Lights nearer the border than this have already settled into the page colour.
  const margin = short * 0.1

  // Each string: the height of its two ends and how far it sags between them, as shares of the band.
  const strings = [
    { left: 0.1, right: 0.17, sag: 0.1 },
    { left: 0.4, right: 0.31, sag: 0.13 },
  ]
  const lights: BokehLight[] = []
  const upper = Math.ceil(count / 2)

  for (let i = 0; i < count; i++) {
    const s = strings[i < upper ? 0 : 1]
    const n = i < upper ? upper : count - upper
    const k = i < upper ? i : i - upper
    // Along the string, a little uneven, as bulbs on a real one are.
    const t = (k + 0.5 + (random() - 0.5) * 0.5) / n
    const size = random()
    const r = short * (0.03 + 0.036 * size)
    const x = margin + t * (width - 2 * margin)
    const hang = s.left + (s.right - s.left) * t + s.sag * 4 * t * (1 - t)
    const y = Math.max(from + r, from + hang * band + (random() - 0.5) * 0.035 * band)

    let pick = random()
    let bulb = BULBS[0]
    for (const b of BULBS) {
      bulb = b
      if ((pick -= b.share) <= 0) break
    }
    // A light further out of focus is a larger and fainter disc.
    const gain = BRIGHTNESS * (0.048 / (0.03 + 0.036 * size)) ** 1.3 * (0.8 + 0.4 * random())
    const tint: Rgb = [bulb.tint[0] * gain, bulb.tint[1] * gain, bulb.tint[2] * gain]
    const warm: Rgb = [
      (bulb.tint[0] * 0.45 + CANDLE[0] * 0.55) * gain * 1.15,
      (bulb.tint[1] * 0.45 + CANDLE[1] * 0.55) * gain * 1.15,
      (bulb.tint[2] * 0.45 + CANDLE[2] * 0.55) * gain * 1.15,
    ]
    lights.push({ x: x / short, y: y / short, r: r / short, phase: random(), tint, warm, rank: random() })
  }
  return lights
}

/**
 * How much of the string is on, 0..1.
 *
 * With the lights of the studio up only a few bulbs show, faintly; as they go down (`dim` → 1)
 * the whole string comes on. Once the gift is in the light (`warm` → 1) a few more stay on than before.
 */
export function bokehLevel(dim: number, warm: number, hero: boolean): number {
  const base = hero ? 0.4 : 0.34 + 0.2 * warm
  return base + (1 - base) * dim
}

/** The share of its light a bulb of `rank` gives at `level`: the string comes on bulb by bulb, not all at once. */
export function bulbGain(rank: number, level: number): number {
  const t = Math.min(1, Math.max(0, (level - rank * 0.72) / 0.28))
  return t * t * (3 - 2 * t)
}

/**
 * Light added to bright paper hardly shows, so with the studio lit the bulbs that are on are
 * driven harder: a faint warm disc on the day set, a clear one on the evening set.
 */
export function bokehDrive(set: SetId, dim: number): number {
  const lit = set === 'day' ? 2.6 : 1.1
  return lit + (1 - lit) * dim
}
