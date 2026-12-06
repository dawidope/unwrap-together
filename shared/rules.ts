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
/**
 * The voice through the room (only when the call cannot go device to device): one chunk, at most, and
 * how many a socket may pass on per second. A chunk is 641 bytes, 25 a second; the rest is headroom for
 * a tab that catches up. Apart from the flipbook's budget and from the words' (JSON) budget.
 */
export const MAX_VOICE_BYTES = 2_048
export const MAX_VOICE_PER_SEC = 60
/**
 * What one socket may say to the room in words (JSON): this many messages a second for as long as it
 * likes, and this many at once after a silence. A hand on the ribbon is 25 a second, the piñata rope 30,
 * signalling a few more; a tab that wakes up sends a second or two's worth in one go. More than that is
 * not a person, and is dropped unheard.
 */
export const MAX_MSGS_PER_SEC = 60
export const MAX_MSG_BURST = 120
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

/** The reaction clip: at most this many frames (10 a second for 3 seconds)… */
export const MAX_REACTION_FRAMES = 30
/** …each a JPEG data URL of at most this many characters… */
export const MAX_REACTION_FRAME_CHARS = 120_000
/** …and the whole upload (the frames and the JSON round them) at most this many bytes: about 3.6 MB. */
export const MAX_REACTION_BODY_BYTES = MAX_REACTION_FRAMES * MAX_REACTION_FRAME_CHARS + 1024
