import type { LookId } from '../../shared/protocol'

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
    core: '#F6F2EA',
    mid: '#EAE4D8',
    midAt: 0.42,
    edge: '#DDD6C8',
    centre: [0.36, 0.32],
    radius: [1.2, 0.62],
  },
  dimmed: {
    core: '#93897A',
    mid: '#62594D',
    midAt: 0.4,
    edge: '#1B1916',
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
    core: '#63503F',
    mid: '#3F3329',
    midAt: 0.4,
    edge: '#1A1714',
    centre: [0.44, 0.38],
    radius: [0.84, 0.46],
  },
  dimmed: {
    core: '#45382D',
    mid: '#2A221D',
    midAt: 0.4,
    edge: '#141210',
    centre: [0.44, 0.44],
    radius: [0.8, 0.42],
  },
  key: 3.2,
  fill: 0.22,
  env: 0.5,
  shadow: { opacity: 0.85, opacityDimmed: 0.8 },
}

/** Every colour and light of the 3D set (spec §7.6, direction A "The Set"). */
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
  /** Phone UI bands the subject must stay clear of, in CSS px. */
  reserved: { top: 150, bottom: 230 },

  looks: {
    'bone-cinnabar': { paper: '#EFEAE0', ribbon: '#A8301E', accent: '#A88645' },
    // Placeholders; a later task tunes these three.
    'kraft-ink': { paper: '#B8946A', ribbon: '#211E1A', accent: '#EFEAE0' },
    'fir-brass': { paper: '#2F4A3A', ribbon: '#A88645', accent: '#EFEAE0' },
    'midnight-snow': { paper: '#1E2536', ribbon: '#F4F1EA', accent: '#A88645' },
  } satisfies Record<LookId, { paper: string; ribbon: string; accent: string }>,
} as const

export type SetId = 'day' | 'evening'
