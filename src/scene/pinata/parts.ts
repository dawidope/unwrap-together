import type { Material } from 'three'
import { PINATA_HP } from '../../../shared/rules'
import type { Look } from '../../looks'
import type { Tier } from '../quality'
import { FLOOR_Y, NO_SHADOW_LAYER } from '../Stage'
import { CrackField, restoredCracks } from './cracks'
import { coreBands, createFringe, createTassels } from './fringe'
import { createHitFx } from './hitFx'
import { createPieceRig } from './pieces'
import { POINTS, createBody, createFloorShadow, createRope, createStarUniforms } from './star'
import { SwingTrail } from './trail'

/** Rope from the pivot (out of the frame) to the knot on the star. */
export const ROPE_LENGTH = 2
/** Darkness of the pool of shadow under the star. */
export const SHADOW_OPACITY = 0.5

/**
 * Everything the piñata is made of, built once: geometry, materials, the
 * crack map, the trail. The seven cones are always the posadas colours; the
 * ball between them takes the `look`. A star that has already taken `damage` in `hits`
 * blows (a late join) starts with that many cracks, made up from `giftId`.
 */
export function createPinataParts(tier: Tier, look: Look, giftId: string, damage: number, hits: number, hp = PINATA_HP) {
  const cracks = new CrackField(tier === 'high' ? 512 : 256)
  for (const crack of restoredCracks(giftId, damage, hits, hp)) cracks.add(crack.seed, crack.damage, true, crack.wear)

  const uniforms = createStarUniforms(cracks.texture)
  const body = createBody(uniforms, look)
  const fringe = createFringe(uniforms, tier, look)
  const tassels = createTassels(uniforms)
  // Long enough that its upper end never comes into the frame.
  const rope = createRope(ROPE_LENGTH + 4)
  const shadow = createFloorShadow(SHADOW_OPACITY)
  const trail = new SwingTrail()
  // The cones as bodies of their own, for when they come off, each with a pool of shadow for when it lies on the floor.
  const rig = createPieceRig(FLOOR_Y)
  const coneShadows = Array.from({ length: POINTS }, () => {
    const pool = createFloorShadow(0)
    pool.visible = false
    pool.scale.set(0.62, 1, 0.44)
    return pool
  })
  const hitFx = createHitFx(tier, FLOOR_Y)
  const core = coreBands(look)
  // The Stage's ground shadow is a sharp print of plain geometry near the
  // floor. The star hangs high and half of it is shaped in the vertex
  // shader, so it brings its own soft shadow instead.
  for (const mesh of [body, fringe, tassels, rope, shadow, trail.mesh, ...coneShadows, ...hitFx.objects]) {
    mesh.layers.set(NO_SHADOW_LAYER)
  }
  // The star's meshes are placed by `uPiece`, not by where they are in the scene.
  body.frustumCulled = false
  return { cracks, uniforms, body, fringe, tassels, rope, shadow, trail, rig, coneShadows, hitFx, core }
}
export type PinataParts = ReturnType<typeof createPinataParts>

/** Frees what `createPinataParts` put on the GPU. */
export function disposePinataParts(parts: PinataParts): void {
  parts.cracks.dispose()
  parts.trail.dispose()
  parts.hitFx.dispose()
  for (const pool of parts.coneShadows) {
    pool.geometry.dispose()
    pool.material.dispose()
  }
  for (const mesh of [parts.body, parts.fringe, parts.tassels, parts.rope, parts.shadow]) {
    mesh.geometry.dispose()
    ;(mesh.material as Material).dispose()
  }
  // The instance matrices and colours are buffers of their own.
  parts.fringe.dispose()
  parts.tassels.dispose()
}
