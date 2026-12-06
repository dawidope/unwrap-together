import { reservedFor, sceneTheme } from './theme'

/** The Stage's lens and camera height (`Stage.tsx`): a 26° lens looking 15° down. */
const HALF_FOV = Math.tan((13 * Math.PI) / 180)
export const CAMERA_ELEVATION = (15 * Math.PI) / 180
/** How far the print leans back from upright once it has landed. */
export const PRINT_LEAN = (15 * Math.PI) / 180
/** How far the slip leans back when it lies in front of the print. */
export const SLIP_LEAN = (58 * Math.PI) / 180

/** The camera looks at a point this far behind the foot of the print: about the middle of its face. */
const TARGET_Z = -0.22
/** Clear space kept between the gift and the edge of the free band, in CSS px. */
const MARGIN = 12
/** The camera stands no closer than this (the print must also fit the width), and no further than that. */
const NEAREST = 0.82
const FURTHEST = 1.5

export type View = { target: [number, number, number]; dolly: number }

/**
 * How far in front of the print's foot a slip of this height lies in a tall
 * picture: far enough that, from the camera, its top edge is just under the
 * print's lower edge.
 */
export function slipFront(height: number): number {
  const clear = 0.03
  return (
    height * Math.sin(SLIP_LEAN) +
    (height * Math.cos(SLIP_LEAN) * Math.cos(CAMERA_ELEVATION) + clear) / Math.sin(CAMERA_ELEVATION)
  )
}

/**
 * Where the Stage's camera should look, and how close it should stand, to
 * read the gift where it has landed: the print (standing at the origin,
 * `printHeight` tall, leaning back) and whatever lies on the floor up to
 * `slipFront` in front of it. Both stay inside the band the Stage keeps free:
 * between the header and the caption strip on a phone, the middle 60% of a
 * wide picture. The camera stands as close as that allows.
 *
 * `width` and `height` are the canvas in CSS px. The framing repeats what the
 * Stage's `CameraRig` does, so the two must change together.
 */
export function polaroidView(o: { width: number; height: number; printHeight: number; slipFront: number }): View {
  const { width, height } = o
  const { top, bottom } = reservedFor(height)
  const phone = height > width
  const band = phone ? Math.min(0.6, Math.max(0.35, (height - top - bottom) / height)) : 0.6
  const fit = (share: number) => sceneTheme.subjectRadius / Math.sin(Math.atan(HALF_FOV * share))
  const framed = Math.max(fit(band), fit((width / height) * 0.9))
  // The free band, as rows of the canvas. On a phone the Stage lifts the picture into it.
  const first = phone ? top : height * 0.2
  const last = phone ? height - bottom : height * 0.8
  const middle = phone ? height / 2 - (bottom - top) / 2 : height / 2

  const sin = Math.sin(CAMERA_ELEVATION)
  const cos = Math.cos(CAMERA_ELEVATION)
  const row = (y: number, z: number, ty: number, distance: number) => {
    const up = (y - ty) * cos - (z - TARGET_Z) * sin
    const depth = distance - ((y - ty) * sin + (z - TARGET_Z) * cos)
    return middle - (up / depth) * (height / 2 / HALF_FOV)
  }
  const headY = o.printHeight * Math.cos(PRINT_LEAN)
  const headZ = -o.printHeight * Math.sin(PRINT_LEAN)

  for (let dolly = NEAREST; ; dolly += 0.01) {
    const distance = framed * dolly
    // Aim so the gift has as much room above it as below it.
    let low = -1
    let high = headY + 1
    for (let i = 0; i < 30; i++) {
      const ty = (low + high) / 2
      const above = row(headY, headZ, ty, distance) - first
      const below = last - row(0, o.slipFront, ty, distance)
      // Looking higher moves the gift down the picture.
      if (above > below) high = ty
      else low = ty
    }
    const ty = (low + high) / 2
    if (row(headY, headZ, ty, distance) - first >= MARGIN || dolly >= FURTHEST) {
      return { target: [0, ty, TARGET_Z], dolly: Math.round(dolly * 100) / 100 }
    }
  }
}
