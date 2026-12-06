import { bowAnchor } from '../scene/anchors'

/**
 * Where the bow of the landing's gift is on screen, so the twine can end on it: the scene's
 * `bowAnchor` (`{ x, y, visible }` in CSS px from the canvas's top left, written every frame).
 */
export const bowSource = bowAnchor

/** The bow on the drawn box that stands in when WebGL is missing, as fractions of that drawing. */
export const DRAWN_BOW = { x: 0.5, y: 0.2 } as const
