import { Color } from 'three'
import { LOOKS } from '../looks'
import { hexToRgb, undevelop } from './agx'

/**
 * One backdrop state: seamless paper of one colour with a pool of light on it.
 * Positions are CSS-like fractions of the canvas, measured from the top left.
 */
export interface Backdrop {
  /** Centre of the pool of light. */
  core: string
  mid: string
  /** Where `mid` sits between the centre (0) and the rim of the pool (1). */
  midAt: number
  /** The paper outside the pool and at the canvas border. Equals the CSS page colour. */
  edge: string
  centre: readonly [number, number]
  /** Radius of the pool as a fraction of canvas width and height. */
  radius: readonly [number, number]
}

export interface SetTheme {
  lit: Backdrop
  /** The same set with the lights down (`dim` = 1). */
  dimmed: Backdrop
  /** Key light intensity. */
  key: number
  /** Fill light intensity. */
  fill: number
  /** Strength of the softbox environment. */
  env: number
  /** How dark the ground shadow is, lit and with the lights down. */
  shadow: { opacity: number; opacityDimmed: number }
}

const day: SetTheme = {
  lit: {
    core: '#47836A',
    mid: '#336752',
    midAt: 0.45,
    edge: '#1F4A3A',
    centre: [0.42, 0.4],
    radius: [1.1, 0.6],
  },
  dimmed: {
    core: '#2F6350',
    mid: '#204637',
    midAt: 0.42,
    edge: '#12291F',
    centre: [0.44, 0.5],
    radius: [0.86, 0.46],
  },
  key: 3.7,
  fill: 0.5,
  env: 1,
  shadow: { opacity: 0.8, opacityDimmed: 0.7 },
}

const evening: SetTheme = {
  lit: {
    core: '#3F7862',
    mid: '#2E6050',
    midAt: 0.42,
    edge: '#1F4A3A',
    centre: [0.44, 0.38],
    radius: [0.84, 0.46],
  },
  dimmed: {
    core: '#2A5A48',
    mid: '#1C4033',
    midAt: 0.42,
    edge: '#12291F',
    centre: [0.44, 0.44],
    radius: [0.8, 0.42],
  },
  key: 3.2,
  fill: 0.22,
  env: 0.5,
  shadow: { opacity: 0.85, opacityDimmed: 0.8 },
}

/**
 * Every colour and light of the 3D set (spec §12, "The Tag"): the gift lies on a sheet of spruce
 * wrapping paper, the same sheet the page is. Both sets are that sheet, `#1F4A3A` at the border
 * and `#12291F` with the lights down; the evening set, the piñata's, has a smaller, lower pool of
 * light and less fill, so the star hangs in a spot.
 */
export const sceneTheme = {
  day,
  evening,

  /** Key light: one large soft source, upper left front, warm-neutral. */
  keyLightK: 4300,
  /** 4300 K as the camera sees it after white balance: warm, not orange. */
  keyLightColor: '#FFE6CC',
  fillLightColor: '#F1ECE4',
  /** Light from under the lid and from inside the piñata, 2700 K. */
  lidLight: '#FFD9A0',
  /**
   * What the spruce paper gives back of a light that falls on it. The backdrop is drawn behind the
   * scene, not lit by it, so a pool of light laid on the floor is tinted by this: on green paper
   * warm light shows as a lighter, yellower green, not as a patch of cream.
   */
  paperBounce: '#4E9474',
  /** The cardboard box under the wrapping: kraft, or bone where the paper itself is kraft. */
  cardboard: { kraft: '#B48D5E', bone: '#E6DFD1' },
  /** Key, fill and softboxes all fall to this share while the gift is being opened. */
  dimTo: 0.58,
  /** Time the lights take to go down or come back, in seconds. */
  dimSeconds: 0.6,
  /** Time the camera takes to settle after a change of `dolly`, in seconds. */
  dollySeconds: 1.6,

  /**
   * Bloom starts above the brightest lit paper (about 1.5 in scene-linear
   * units), so only light sources and sharp glints glow. Emissive lid light
   * and burst sparks need an intensity of 5 or more to bloom.
   */
  bloom: { threshold: 2.6, smoothing: 0.5, intensity: 0.55, radius: 0.72 },
  /** AgX mutes colour; this gives the ribbon and the crepe their chroma back. */
  saturation: 1.2,
  /** Film grain amplitude, in display (gamma) units. */
  grain: 0.022,
  /** Width of the band, as a share of the short canvas side, over which the backdrop settles into the page colour. */
  feather: 0.2,

  /** Radius of the sphere the subject is framed in, around `cameraTarget`. */
  subjectRadius: 1.1,
  /** Phone UI bands the subject must stay clear of, in CSS px. The bottom one holds the cue tag and, under its text, the hosting badge. */
  reserved: { top: 150, bottom: 290 },

  /** Paper, ribbon and star colours of the four looks: the same list the UI's swatches are drawn from. */
  looks: LOOKS,
} as const

export type SetId = 'day' | 'evening'

/**
 * The albedo that shows as `hex` on the screen where the key light falls on
 * it. The film curve (AgX, then saturation) brightens and shifts a lit colour
 * (a cinnabar albedo comes out orange) and the key is warm, so the material
 * is given the colour that develops into the swatch instead. `exposure` is
 * how much of the key the surface sends to the camera on its lit side, for a
 * white albedo, in scene-linear units, and `gloss` is the light it reflects
 * whatever its colour (the softboxes, mirrored in its surface); both were
 * measured per material in the lab. A dark sheet cannot show darker than its
 * gloss: there its albedo goes to almost nothing.
 *
 * The curve rolls off long before white, so no albedo shows as a near-white
 * swatch: bone and snow stay what they are, and take the warmth of the light.
 */
export function studioAlbedo(hex: string, exposure: number, gloss = 0): Color {
  const light = new Color(sceneTheme.keyLightColor)
  const [r, g, b] = undevelop(hexToRgb(hex), sceneTheme.saturation)
  const albedo = new Color().setRGB(
    Math.max(0.004, r / light.r - gloss) / exposure,
    Math.max(0.004, g / light.g - gloss) / exposure,
    Math.max(0.004, b / light.b - gloss) / exposure,
  )
  return Math.max(albedo.r, albedo.g, albedo.b) > 1 ? new Color(hex) : albedo
}

/**
 * The bands of `sceneTheme.reserved` on a canvas `height` px tall. On a short phone the page's
 * header and cue tag are more compact (see theme.css, max-height 700 px), so the bands give way in
 * step and the subject keeps a band of its own.
 */
export function reservedFor(height: number): { top: number; bottom: number } {
  const { top, bottom } = sceneTheme.reserved
  return { top: Math.min(top, Math.round(height * 0.22)), bottom: Math.min(bottom, Math.round(height * 0.4)) }
}
