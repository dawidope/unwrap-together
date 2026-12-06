/** Frames a second the reaction clip is recorded at, and so played at. */
export const CLIP_FPS = 10
/** Seconds of the recipient's face the clip keeps. */
export const CLIP_SECONDS = 3
/** How the reaction clip plays (`ReactionPlayer`, and the GIF made of it): each frame this long… */
export const CLIP_FRAME_MS = 1000 / CLIP_FPS
/** …and the last one held this long before it starts again. */
export const CLIP_HOLD_MS = 1000
/** The saved GIF is at most this wide: small enough to send on, and a GIF has 256 colours to show it with anyway. */
export const GIF_MAX_WIDTH = 360
