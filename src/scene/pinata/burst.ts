import { mulberry32 } from '../../../shared/rng'
import { BASE_D, CONE_R, CORE_R, CREPE, FOIL_FROM, POINTS, TIP_D } from './star'

export type BurstKind = 'shard' | 'candy' | 'confetti' | 'tissue' | 'glitter'

/**
 * One piece of the burst at the moment the star gives way. `pos` is measured
 * from the centre of the star, in the star's own axes; `vel` is in world units
 * per second; `spin` is the axis the piece tumbles about, times its rate in
 * radians per second; `scale` is its size in world units.
 */
export interface BurstParticle {
  kind: BurstKind
  pos: [number, number, number]
  vel: [number, number, number]
  spin: [number, number, number]
  color: string
  scale: number
}

export type BurstCounts = Record<BurstKind, number>

/** What the star holds, on the high tier. */
export const BURST_COUNTS: BurstCounts = { shard: 90, candy: 60, confetti: 400, tissue: 60, glitter: 180 }

export const BURST_KINDS: readonly BurstKind[] = ['shard', 'candy', 'confetti', 'tissue', 'glitter']

/** The gold foil of the cone tips. A piece of this colour is metal. */
export const FOIL = '#E8BC62'
const BONE = '#EFEAE0'
const CORE_DEFAULT: readonly string[] = [CREPE[0], CREPE[1], CREPE[2]]

/** Sweet wrappers: the crepe colours, a little candied. */
const WRAPPERS = ['#D8347A', '#F2B233', '#1FA7A2', '#D9483A', '#3A66C4', '#3C9E68', '#EE7B35', '#F3EDE2']
const CONFETTI = [...CREPE, ...CREPE, FOIL, FOIL, BONE]
const GOLD = [FOIL]
const TISSUE = [CREPE[0], CREPE[1], CREPE[2], CREPE[4], CREPE[6], BONE, '#F4C9D6']

/** `BURST_COUNTS` times the tier's `particleScale`. */
export function burstCounts(scale: number): BurstCounts {
  return {
    shard: Math.round(BURST_COUNTS.shard * scale),
    candy: Math.round(BURST_COUNTS.candy * scale),
    confetti: Math.round(BURST_COUNTS.confetti * scale),
    tissue: Math.round(BURST_COUNTS.tissue * scale),
    glitter: Math.round(BURST_COUNTS.glitter * scale),
  }
}

type V3 = [number, number, number]

/** A point on the unit sphere, evenly spread. */
function onSphere(rnd: () => number): V3 {
  const y = rnd() * 2 - 1
  const a = rnd() * Math.PI * 2
  const r = Math.sqrt(1 - y * y)
  return [r * Math.cos(a), y, r * Math.sin(a)]
}

function spinOf(rnd: () => number, min: number, max: number): V3 {
  const [x, y, z] = onSphere(rnd)
  const rate = min + (max - min) * rnd()
  return [x * rate, y * rate, z * rate]
}

const pick = <T>(rnd: () => number, from: readonly T[]): T => from[Math.floor(rnd() * from.length) % from.length]

/** A piece of the star's skin: it starts where the skin was and leaves along the way out. */
function shard(rnd: () => number, core: readonly string[]): BurstParticle {
  let pos: V3
  let color: string

  if (rnd() < 0.4) {
    // The ball, in its bands of crepe.
    const n = onSphere(rnd)
    pos = [n[0] * CORE_R, n[1] * CORE_R, n[2] * CORE_R]
    color = core[Math.min(core.length - 1, Math.floor(((1 - n[1]) / 2) * core.length))]
  } else {
    // A cone: somewhere along it and around it. Its last quarter is gold foil.
    const k = Math.floor(rnd() * POINTS) % POINTS
    const t = rnd()
    const a = ((k + 0.5) / POINTS) * Math.PI * 2
    const dx = Math.sin(a)
    const dy = Math.cos(a)
    const along = BASE_D + t * (TIP_D - BASE_D)
    const around = rnd() * Math.PI * 2
    const r = CONE_R * (1 - t)
    // Across the cone: the in-plane normal of its axis, and z.
    pos = [dx * along + dy * r * Math.cos(around), dy * along - dx * r * Math.cos(around), r * Math.sin(around)]
    color = t > FOIL_FROM ? FOIL : CREPE[k]
  }

  const length = Math.hypot(pos[0], pos[1], pos[2])
  const out: V3 = [pos[0] / length, pos[1] / length, pos[2] / length]
  // The scatter is always smaller than the push, so every piece leaves outward.
  const speed = 3 + 4.4 * rnd() * rnd()
  const stray = onSphere(rnd)
  const s = 0.34 * speed * rnd()
  return {
    kind: 'shard',
    pos,
    vel: [out[0] * speed + stray[0] * s, out[1] * speed + stray[1] * s + 0.7, out[2] * speed * 1.25 + stray[2] * s],
    spin: spinOf(rnd, 5, 16),
    color,
    scale: 0.11 + 0.11 * rnd(),
  }
}

/** Something from inside the star, thrown up and out. */
function filling(
  rnd: () => number,
  kind: BurstKind,
  o: { within: number; slow: number; fast: number; up: number; spin: [number, number]; size: [number, number]; colors: readonly string[] },
): BurstParticle {
  const at = onSphere(rnd)
  const r = o.within * Math.cbrt(rnd())
  const dir = onSphere(rnd)
  // Mostly slow, a few fast: the cloud has a dense heart and long streamers.
  const speed = o.slow + (o.fast - o.slow) * rnd() ** 1.7
  return {
    kind,
    pos: [at[0] * r, at[1] * r, at[2] * r],
    vel: [dir[0] * speed, dir[1] * speed * 0.85 + o.up * (0.5 + rnd()), dir[2] * speed * 0.8],
    spin: spinOf(rnd, o.spin[0], o.spin[1]),
    color: pick(rnd, o.colors),
    scale: o.size[0] + (o.size[1] - o.size[0]) * rnd(),
  }
}

const MAKE: Record<BurstKind, (rnd: () => number, core: readonly string[]) => BurstParticle> = {
  shard,
  candy: (rnd) =>
    filling(rnd, 'candy', { within: 0.2, slow: 1.4, fast: 5.6, up: 1.7, spin: [3, 11], size: [0.085, 0.11], colors: WRAPPERS }),
  confetti: (rnd) =>
    filling(rnd, 'confetti', { within: 0.26, slow: 1, fast: 11, up: 1.8, spin: [7, 20], size: [0.036, 0.062], colors: CONFETTI }),
  tissue: (rnd) =>
    filling(rnd, 'tissue', { within: 0.24, slow: 1.2, fast: 8, up: 2, spin: [2, 6], size: [0.26, 0.44], colors: TISSUE }),
  // Gold dust: it hangs in the air and catches the light as it turns.
  glitter: (rnd) =>
    filling(rnd, 'glitter', { within: 0.22, slow: 0.8, fast: 9.5, up: 1.5, spin: [9, 26], size: [0.016, 0.03], colors: GOLD }),
}

const SALT: Record<BurstKind, number> = {
  shard: 0x51ed270b,
  candy: 0x2545f491,
  confetti: 0x9e3779b9,
  tissue: 0x7f4a7c15,
  glitter: 0x1b873593,
}

/**
 * Everything small that flies when the star bursts, in the order shard,
 * candy, confetti, tissue, glitter (the cones are `burstChunks`). A pure function of its arguments: the same seed gives the
 * same pieces on every device. Each kind draws from its own stream, so a tier
 * with fewer pieces shows the first of the same ones. `core` is the colours of
 * the star's ball from the top down (it follows the gift's look); the colours
 * take no random numbers, so the motion is the same for every look.
 */
export function burstParticles(seed: number, counts: BurstCounts, core: readonly string[] = CORE_DEFAULT): BurstParticle[] {
  const out: BurstParticle[] = []
  for (const kind of BURST_KINDS) {
    const rnd = mulberry32((seed ^ SALT[kind]) >>> 0)
    for (let i = 0; i < counts[kind]; i++) out.push(MAKE[kind](rnd, core))
  }
  return out
}

/** What one blow knocks off the star: scraps of skin, flakes of crepe and, from a hard one, shreds of tissue. */
export type ScrapCounts = { shard: number; confetti: number; tissue: number }

/** How many scraps a blow of this `damage` (1 to 3) knocks off. */
export function scrapCounts(damage: number): ScrapCounts {
  const d = Math.min(3, Math.max(1, Math.round(damage)))
  return { shard: d, confetti: 3 + 2 * d, tissue: d - 1 }
}

/**
 * The scraps one blow knocks off, in the order shard, confetti, tissue. A
 * pure function of the crack's seed, so every screen sees the same ones.
 * `at` is where the stick landed on the ball, as a unit vector in the
 * star's own axes; the scraps leave from there, outward and off to `side`
 * (-1 or 1, the way the stick was going). `core` as for `burstParticles`.
 */
export function hitScraps(
  seed: number,
  damage: number,
  at: readonly [number, number, number],
  side: number,
  core: readonly string[] = CORE_DEFAULT,
): BurstParticle[] {
  const rnd = mulberry32((seed ^ 0x68e31da4) >>> 0)
  const counts = scrapCounts(damage)
  const hard = Math.min(3, Math.max(1, damage)) / 3
  const out: BurstParticle[] = []
  const make = (kind: BurstKind, size: [number, number], spin: [number, number], colors: readonly string[], fast: number) => {
    const stray = onSphere(rnd)
    const speed = (0.9 + fast * rnd() * rnd()) * (0.6 + 0.4 * hard)
    const jitter = onSphere(rnd)
    out.push({
      kind,
      pos: [at[0] * CORE_R + jitter[0] * 0.04, at[1] * CORE_R + jitter[1] * 0.04, at[2] * CORE_R + 0.02 + Math.abs(jitter[2]) * 0.04],
      vel: [
        at[0] * speed + stray[0] * speed * 0.7 + side * speed * 0.55,
        at[1] * speed + stray[1] * speed * 0.6 + 0.9 + 1.1 * rnd(),
        at[2] * speed + Math.abs(stray[2]) * speed * 0.5,
      ],
      spin: spinOf(rnd, spin[0], spin[1]),
      color: pick(rnd, colors),
      scale: size[0] + (size[1] - size[0]) * rnd(),
    })
  }
  for (let i = 0; i < counts.shard; i++) make('shard', [0.05, 0.09], [6, 16], core, 2.2)
  for (let i = 0; i < counts.confetti; i++) make('confetti', [0.03, 0.05], [8, 20], [...core, ...CONFETTI], 3.6)
  for (let i = 0; i < counts.tissue; i++) make('tissue', [0.14, 0.24], [2, 6], core, 2.4)
  return out
}
