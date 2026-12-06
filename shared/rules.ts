export const TILE_GRID = 8                     // tiles per face edge
export const BOX_FACES = 5                     // no bottom
export const TILE_COUNT = BOX_FACES * TILE_GRID * TILE_GRID   // 320
export const PEEL_REVEAL_RATIO = 0.85
export const RIBBON_THRESHOLD = 0.8
export const RIBBON_HOLD_MS = 500
export const PULL_STALE_MS = 300               // a pull value older than this counts as 0
/** Damage the star takes before it bursts: ten full-power hits (3 each), about a dozen for a mixed hand (see `damageFor`). */
export const PINATA_HP = 30
export const SWING_COOLDOWN_MS = 350
export const PINATA_INTRO_MS = 3000            // 'together' phase length in pinata mode
export const MAX_FRAME_BYTES = 65_536
export const MAX_FRAMES_PER_SEC = 12
/** WebRTC signalling through the room: one message's JSON, at most, and how many a sender may pass on per second. */
export const MAX_RTC_CHARS = 65_536
export const MAX_RTC_PER_SEC = 50

export function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n))
}
export function clampUnit(n: number): number {
  return Math.min(1, Math.max(-1, n))
}
export function damageFor(hit: boolean, power: number): number {
  return hit ? 1 + Math.round(2 * clamp01(power)) : 0
}
