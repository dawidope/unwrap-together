import { Matrix4, Vector3, type Ray } from 'three'
import { TILE_GRID } from '../../../shared/rules'

/** The box stands turned a little, one corner towards the camera. */
export const BOX_YAW = 0.62
/** Where the camera looks while the box is on the set. */
export const BOX_CAMERA_TARGET: [number, number, number] = [0, 0.6, 0]

/** The cardboard box under the paper: open at the top, its rim up inside the lid. */
export const BODY = { w: 1.27, h: 0.93, wall: 0.022 }
/** Height at which the lid's skirt ends, leaving a thin gap that light gets through. */
export const SEAM_Y = 0.84
/** The lid: a shell a little wider than the box, its skirt down over the rim. */
export const LID = { w: 1.32, h: 0.24, gap: 0.012, wall: 0.02 }
/** The paper: a plain cuboid wrapped round box and lid. */
export const HULL = { w: 1.332, h: SEAM_Y + LID.gap + LID.h + 0.006 }
/** Height of the gap under the lid, as `v` on a side face. */
export const SEAM_V = (SEAM_Y + LID.gap / 2) / HULL.h

const HALF = HULL.w / 2

/**
 * The five paper faces in the box's own space: where `u = v = 0` is, and the
 * directions `u`, `v` and "out of the paper" run in. Seen from outside, `u`
 * runs to the right and `v` up (on the top: away from face 0).
 */
export const FACES: readonly { origin: Vector3; u: Vector3; v: Vector3; n: Vector3; w: number; h: number }[] = [
  face([-HALF, 0, HALF], [1, 0, 0], [0, 1, 0], HULL.h),
  face([HALF, 0, HALF], [0, 0, -1], [0, 1, 0], HULL.h),
  face([HALF, 0, -HALF], [-1, 0, 0], [0, 1, 0], HULL.h),
  face([-HALF, 0, -HALF], [0, 0, 1], [0, 1, 0], HULL.h),
  face([-HALF, HULL.h, HALF], [1, 0, 0], [0, 0, -1], HULL.w),
]

function face(origin: number[], u: number[], v: number[], h: number) {
  const U = new Vector3().fromArray(u)
  const V = new Vector3().fromArray(v)
  return { origin: new Vector3().fromArray(origin), u: U, v: V, n: new Vector3().crossVectors(U, V), w: HULL.w, h }
}

const ex = new Vector3()
const ey = new Vector3()
const ez = new Vector3()

/** Places a unit square (x, y in -0.5..0.5, facing +z) on a tile of the paper. */
export function tileMatrix(id: number, out: Matrix4): Matrix4 {
  const f = FACES[Math.floor(id / (TILE_GRID * TILE_GRID))]
  const row = Math.floor((id % (TILE_GRID * TILE_GRID)) / TILE_GRID)
  const col = id % TILE_GRID
  const sx = f.w / TILE_GRID
  const sy = f.h / TILE_GRID
  ex.copy(f.u).multiplyScalar(sx)
  ey.copy(f.v).multiplyScalar(sy)
  ez.copy(f.n).multiplyScalar(Math.sqrt(sx * sy))
  out.makeBasis(ex, ey, ez)
  return out.setPosition(
    f.origin.x + ex.x * (col + 0.5) + ey.x * (row + 0.5),
    f.origin.y + ex.y * (col + 0.5) + ey.y * (row + 0.5),
    f.origin.z + ex.z * (col + 0.5) + ey.z * (row + 0.5),
  )
}

/** A point of the paper, in the box's own space. */
export function facePoint(faceIndex: number, u: number, v: number, out: Vector3): Vector3 {
  const f = FACES[faceIndex]
  return out
    .copy(f.origin)
    .addScaledVector(f.u, u * f.w)
    .addScaledVector(f.v, v * f.h)
}

export type PaperHit = { face: number; u: number; v: number }

/**
 * Where a ray, given in the box's own space, first meets the paper.
 * Fills `out` and returns true, or returns false if it misses the box.
 */
export function hitPaper(ray: Ray, out: PaperHit): boolean {
  const o = ray.origin
  const d = ray.direction
  let near = -Infinity
  let far = Infinity
  let axis = 0
  for (let i = 0; i < 3; i++) {
    const from = o.getComponent(i)
    const dir = d.getComponent(i)
    const lo = i === 1 ? 0 : -HALF
    const hi = i === 1 ? HULL.h : HALF
    if (Math.abs(dir) < 1e-9) {
      if (from < lo || from > hi) return false
      continue
    }
    let t0 = (lo - from) / dir
    let t1 = (hi - from) / dir
    if (t0 > t1) {
      const swap = t0
      t0 = t1
      t1 = swap
    }
    if (t0 > near) {
      near = t0
      axis = i
    }
    far = Math.min(far, t1)
  }
  if (near > far || near < 0) return false

  const sign = d.getComponent(axis) < 0 ? 1 : -1
  if (axis === 1 && sign < 0) return false // from below: there is no paper under the box
  const index = axis === 1 ? 4 : axis === 2 ? (sign > 0 ? 0 : 2) : sign > 0 ? 1 : 3
  const f = FACES[index]
  ex.copy(d).multiplyScalar(near).add(o).sub(f.origin)
  out.face = index
  out.u = Math.min(1, Math.max(0, ex.dot(f.u) / f.w))
  out.v = Math.min(1, Math.max(0, ex.dot(f.v) / f.h))
  return true
}
