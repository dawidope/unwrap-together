/**
 * The film curve of the stage, on the CPU: three.js AgX tone mapping followed
 * by the stage's saturation step, and its inverse.
 *
 * The backdrop is specified as colours on the screen. To let it take part in
 * the picture like everything else (light blooming over it, particles and
 * shadows blending with it) it has to enter the scene before tone mapping, so
 * we ask: which scene colour develops into exactly this screen colour?
 *
 * `develop` must stay in step with `AgXToneMapping` in three's
 * `tonemapping_pars_fragment` and with the saturation line in DevelopEffect.
 */

export type Rgb = [number, number, number]
type Mat3 = [Rgb, Rgb, Rgb] // columns, as in GLSL

const SRGB_TO_REC2020: Mat3 = [
  [0.6274, 0.0691, 0.0164],
  [0.3293, 0.9195, 0.088],
  [0.0433, 0.0113, 0.8956],
]
const REC2020_TO_SRGB: Mat3 = [
  [1.6605, -0.1246, -0.0182],
  [-0.5876, 1.1329, -0.1006],
  [-0.0728, -0.0083, 1.1187],
]
const INSET: Mat3 = [
  [0.856627153315983, 0.137318972929847, 0.11189821299995],
  [0.0951212405381588, 0.761241990602591, 0.0767994186031903],
  [0.0482516061458583, 0.101439036467562, 0.811302368396859],
]
const OUTSET: Mat3 = [
  [1.1271005818144368, -0.1413297634984383, -0.14132976349843826],
  [-0.11060664309660323, 1.157823702216272, -0.11060664309660294],
  [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405],
]
const MIN_EV = -12.47393
const MAX_EV = 4.026069
const LUMA: Rgb = [0.2126, 0.7152, 0.0722]

const mul = (m: Mat3, v: Rgb): Rgb => [
  m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2],
  m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2],
  m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2],
]

function invert(m: Mat3): Mat3 {
  const [[a, d, g], [b, e, h], [c, f, i]] = m // rows a b c / d e f / g h i
  const A = e * i - f * h
  const B = f * g - d * i
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  return [
    [A / det, B / det, C / det],
    [(c * h - b * i) / det, (a * i - c * g) / det, (b * g - a * h) / det],
    [(b * f - c * e) / det, (c * d - a * f) / det, (a * e - b * d) / det],
  ]
}

const SRGB_TO_REC2020_INV = invert(SRGB_TO_REC2020)
const REC2020_TO_SRGB_INV = invert(REC2020_TO_SRGB)
const INSET_INV = invert(INSET)
const OUTSET_INV = invert(OUTSET)

const map = (v: Rgb, f: (x: number) => number): Rgb => [f(v[0]), f(v[1]), f(v[2])]
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const luma = (v: Rgb) => v[0] * LUMA[0] + v[1] * LUMA[1] + v[2] * LUMA[2]

const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055)
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))

/** The sigmoid of AgX, as three approximates it. */
function contrast(x: number): number {
  const x2 = x * x
  const x4 = x2 * x2
  return (
    15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232
  )
}

/** Inverse of `contrast` on 0..1, where it rises steadily. */
function uncontrast(y: number): number {
  let lo = 0
  let hi = 1
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (contrast(mid) < y) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** `#RRGGBB` to sRGB-encoded 0..1 components. */
export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** Scene-linear colour to the sRGB-encoded colour on the screen. */
export function develop(scene: Rgb, saturation: number): Rgb {
  let c = mul(INSET, mul(SRGB_TO_REC2020, scene))
  c = map(c, (v) => clamp01((Math.log2(Math.max(v, 1e-10)) - MIN_EV) / (MAX_EV - MIN_EV)))
  c = mul(OUTSET, map(c, contrast))
  c = map(mul(REC2020_TO_SRGB, map(c, (v) => Math.pow(Math.max(0, v), 2.2))), clamp01)
  const l = luma(c)
  return map(c, (v) => clamp01(encode(Math.max(0, l + (v - l) * saturation))))
}

/** The scene-linear colour that `develop` turns into this sRGB-encoded screen colour. */
export function undevelop(display: Rgb, saturation: number): Rgb {
  let c = map(display, decode)
  const l = luma(c)
  c = map(c, (v) => l + (v - l) / saturation)
  c = map(mul(REC2020_TO_SRGB_INV, c), (v) => Math.pow(Math.max(0, v), 1 / 2.2))
  c = map(mul(OUTSET_INV, c), (v) => Math.pow(2, uncontrast(v) * (MAX_EV - MIN_EV) + MIN_EV))
  return mul(SRGB_TO_REC2020_INV, mul(INSET_INV, c))
}
