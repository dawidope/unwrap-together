import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { GRIP, burstChunks, clearOf, createPieceRig, launchPiece, layPiece, stepPieces, writePieces } from './pieces'
import { CONE_DIRS, POINTS, TIP_D } from './star'

const REST = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.42, 0, 1]

const run = (seed: number, seconds: number, skip = -1) => {
  const rig = createPieceRig(0)
  const chunks = burstChunks(seed)
  for (let i = 0; i < POINTS; i++) if (i !== skip) launchPiece(rig, i, REST, chunks[i])
  for (let i = 0; i < Math.round(seconds * 120); i++) stepPieces(rig)
  return rig
}

describe('burstChunks', () => {
  it('same seed same flight for every cone', () => {
    expect(burstChunks(7)).toEqual(burstChunks(7))
    expect(burstChunks(7)).not.toEqual(burstChunks(8))
    expect(burstChunks(7)).toHaveLength(POINTS)
  })

  it('every cone leaves along its own axis, and tumbles', () => {
    for (const seed of [1, 7, 12345, 0xffffffff]) {
      burstChunks(seed).forEach((c, i) => {
        // Outward in the plane of the star, apart from the lift every piece gets.
        expect(c.vel[0] * CONE_DIRS[i].x + (c.vel[1] - 2.1) * CONE_DIRS[i].y).toBeGreaterThanOrEqual(0)
        expect(Math.hypot(...c.axis)).toBeCloseTo(1, 5)
        expect(Math.abs(c.rate)).toBeGreaterThan(3)
      })
    }
  })
})

describe('the cones as rigid pieces', () => {
  it('starts each cone exactly where it sits on the star at rest', () => {
    const rig = run(7, 0)
    const out = Array.from({ length: POINTS + 1 }, () => new Matrix4())
    const hang = Array.from({ length: POINTS }, () => new Vector3())
    writePieces(rig, 1, out, hang)
    for (let i = 0; i < POINTS; i++) {
      expect(rig.pos[i * 3]).toBeCloseTo(CONE_DIRS[i].x * GRIP, 6)
      expect(rig.pos[i * 3 + 1]).toBeCloseTo(1.42 + CONE_DIRS[i].y * GRIP, 6)
      // The matrix takes the star's own axes to where the star hangs: nothing has moved yet.
      const tip = new Vector3(CONE_DIRS[i].x * TIP_D, CONE_DIRS[i].y * TIP_D, 0).applyMatrix4(out[i])
      expect(tip.x).toBeCloseTo(CONE_DIRS[i].x * TIP_D, 5)
      expect(tip.y).toBeCloseTo(1.42 + CONE_DIRS[i].y * TIP_D, 5)
      expect(tip.z).toBeCloseTo(0, 5)
      expect(hang[i].y).toBeCloseTo(-1, 6)
    }
    // The ball's matrix is not this module's to write.
    expect(out[POINTS].elements).toEqual(new Matrix4().elements)
  })

  it('is the same on every device: same seed, same state after the same steps', () => {
    const a = run(7, 1.5)
    const b = run(7, 1.5)
    expect(Array.from(a.pos)).toEqual(Array.from(b.pos))
    expect(Array.from(a.quat)).toEqual(Array.from(b.quat))
    expect(Array.from(a.hang)).toEqual(Array.from(b.hang))
    expect(Array.from(a.pos)).not.toEqual(Array.from(run(8, 1.5).pos))
  })

  it('a cone that fell off earlier does not change how the others fly', () => {
    const all = run(7, 1.2)
    const six = run(7, 1.2, 3)
    for (let i = 0; i < POINTS; i++) {
      if (i === 3) continue
      expect(Array.from(six.pos.subarray(i * 3, i * 3 + 3))).toEqual(Array.from(all.pos.subarray(i * 3, i * 3 + 3)))
    }
    expect(six.loose[3]).toBe(0)
  })

  it('every cone comes to rest lying on its side on the floor, tip down', () => {
    for (const seed of [7, 99, 31337]) {
      const rig = run(seed, 9)
      expect(rig.awake).toBe(0)
      const out = Array.from({ length: POINTS + 1 }, () => new Matrix4())
      const hang = Array.from({ length: POINTS }, () => new Vector3())
      writePieces(rig, 1, out, hang)
      for (let i = 0; i < POINTS; i++) {
        const dir = CONE_DIRS[i]
        const tip = new Vector3(dir.x * TIP_D, dir.y * TIP_D, 0).applyMatrix4(out[i])
        const grip = new Vector3(dir.x * GRIP, dir.y * GRIP, 0).applyMatrix4(out[i])
        expect(grip.y).toBeGreaterThan(0.05)
        expect(grip.y).toBeLessThan(0.16)
        expect(tip.y).toBeGreaterThan(-0.01)
        expect(tip.y).toBeLessThan(grip.y)
        // Its tassel lies along the floor, not through it.
        expect(hang[i].y).toBeGreaterThan(-0.05)
      }
      const before = Array.from(rig.pos)
      stepPieces(rig)
      expect(Array.from(rig.pos)).toEqual(before)
    }
  })

  it('no cone comes to rest under the star, where the gift lands', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const rig = run(seed * 7919, 10)
      expect(rig.awake).toBe(0)
      // To the right of the print, or behind it: never between the gift and the camera.
      for (let i = 0; i < POINTS; i++) expect(clearOf(rig.pos[i * 3] + 0.08, rig.pos[i * 3 + 2] - 0.08)).toBe(true)
    }
  })

  it('never goes through the floor', () => {
    const rig = createPieceRig(0)
    const chunks = burstChunks(5)
    for (let i = 0; i < POINTS; i++) launchPiece(rig, i, REST, chunks[i])
    for (let step = 0; step < 6 * 120; step++) {
      stepPieces(rig)
      for (let i = 0; i < POINTS; i++) expect(rig.pos[i * 3 + 1]).toBeGreaterThanOrEqual(0.099)
    }
  })

  it('lays a cone on the floor for a screen that joins late', () => {
    const rig = createPieceRig(0)
    layPiece(rig, 2, 0.6, 0.4, -0.5)
    expect(rig.loose[2]).toBe(1)
    expect(rig.awake).toBe(0)
    const out = Array.from({ length: POINTS + 1 }, () => new Matrix4())
    const hang = Array.from({ length: POINTS }, () => new Vector3())
    writePieces(rig, 0.3, out, hang)
    const tip = new Vector3(CONE_DIRS[2].x * TIP_D, CONE_DIRS[2].y * TIP_D, 0).applyMatrix4(out[2])
    expect(tip.y).toBeGreaterThan(0)
    expect(tip.y).toBeLessThan(0.08)
    // A late launch of the others leaves it where it lies.
    const chunks = burstChunks(5)
    for (let i = 0; i < POINTS; i++) if (!rig.loose[i]) launchPiece(rig, i, REST, chunks[i])
    expect(rig.awake).toBe(POINTS - 1)
    for (let step = 0; step < 120; step++) stepPieces(rig)
    expect(rig.pos[2 * 3]).toBeCloseTo(0.6, 6)
  })
})
