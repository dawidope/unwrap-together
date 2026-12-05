import { describe, expect, it } from 'vitest'
import { CAMERA_ELEVATION, PRINT_LEAN, polaroidView, slipFront } from './polaroidView'

const HALF_FOV = Math.tan((13 * Math.PI) / 180)

/** The Stage's camera, as `CameraRig` places it: the row of the canvas a point lands on. */
function row(view: { target: [number, number, number]; dolly: number }, width: number, height: number, y: number, z: number): number {
  const phone = height > width
  const band = phone ? Math.min(0.6, Math.max(0.35, (height - 380) / height)) : 0.6
  const fit = (share: number) => 1.1 / Math.sin(Math.atan(HALF_FOV * share))
  const distance = Math.max(fit(band), fit((width / height) * 0.9)) * view.dolly
  const [, ty, tz] = view.target
  const up = (y - ty) * Math.cos(CAMERA_ELEVATION) - (z - tz) * Math.sin(CAMERA_ELEVATION)
  const depth = distance - ((y - ty) * Math.sin(CAMERA_ELEVATION) + (z - tz) * Math.cos(CAMERA_ELEVATION))
  const lift = phone ? 40 : 0
  return height / 2 - lift - (up / depth) * (height / 2 / HALF_FOV)
}

/** Rows of the top of the print and of the lowest thing on the floor. */
function span(width: number, height: number, printHeight: number, slipHeight: number) {
  const front = height > width && slipHeight > 0 ? slipFront(slipHeight) : 0
  const view = polaroidView({ width, height, printHeight, slipFront: front })
  const top = row(view, width, height, printHeight * Math.cos(PRINT_LEAN), -printHeight * Math.sin(PRINT_LEAN))
  const bottom = row(view, width, height, 0, front)
  return { top, bottom, view }
}

describe('polaroidView', () => {
  const prints = [1.66, 1.9, 2.0]
  const slips = [0, 0.23, 0.35, 0.47, 0.58]

  it('keeps the print and the slip between the phone bands, whatever the note', () => {
    for (const [w, h] of [[412, 915], [390, 844], [360, 740]]) {
      for (const print of prints) {
        for (const slip of slips) {
          const { top, bottom } = span(w, h, print, slip)
          expect(top, `${w}x${h} print ${print} slip ${slip}`).toBeGreaterThanOrEqual(150 + 6)
          expect(bottom, `${w}x${h} print ${print} slip ${slip}`).toBeLessThanOrEqual(h - 230 - 6)
        }
      }
    }
  })

  it('keeps the print in the middle 60% of a wide picture, with room to spare', () => {
    for (const [w, h] of [[1316, 921], [1920, 1080], [1024, 768]]) {
      for (const print of prints) {
        const { top, bottom } = span(w, h, print, 0.58)
        expect(top).toBeGreaterThanOrEqual(h * 0.2 + 6)
        expect(bottom).toBeLessThanOrEqual(h * 0.8 - 6)
      }
    }
  })

  it('stands no further back than it has to: an ordinary gift is read close', () => {
    expect(span(412, 915, 1.66, 0.23).view.dolly).toBeLessThanOrEqual(0.86)
    expect(span(1316, 921, 1.66, 0.23).view.dolly).toBeLessThanOrEqual(0.86)
  })
})
