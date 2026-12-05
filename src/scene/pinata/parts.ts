import type { Material } from 'three'
import type { Look } from '../../looks'
import type { Tier } from '../quality'
import { NO_SHADOW_LAYER } from '../Stage'
import { CrackField, restoredCracks } from './cracks'
import { createFringe, createTassels } from './fringe'
import { createBody, createFloorShadow, createRope, createStarUniforms } from './star'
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
export function createPinataParts(tier: Tier, look: Look, giftId: string, damage: number, hits: number) {
  const cracks = new CrackField(tier === 'high' ? 512 : 256)
  for (const crack of restoredCracks(giftId, damage, hits)) cracks.add(crack.seed, crack.damage, true)

  const uniforms = createStarUniforms(cracks.texture)
  const body = createBody(uniforms, look)
  const fringe = createFringe(uniforms, tier, look)
  const tassels = createTassels(uniforms)
  // Long enough that its upper end never comes into the frame.
  const rope = createRope(ROPE_LENGTH + 4)
  const shadow = createFloorShadow(SHADOW_OPACITY)
  const trail = new SwingTrail()
  // The Stage's ground shadow is a sharp print of plain geometry near the
  // floor. The star hangs high and half of it is shaped in the vertex
  // shader, so it brings its own soft shadow instead.
  for (const mesh of [body, fringe, tassels, rope, shadow, trail.mesh]) mesh.layers.set(NO_SHADOW_LAYER)
  return { cracks, uniforms, body, fringe, tassels, rope, shadow, trail }
}
export type PinataParts = ReturnType<typeof createPinataParts>

/** Frees what `createPinataParts` put on the GPU. */
export function disposePinataParts(parts: PinataParts): void {
  parts.cracks.dispose()
  parts.trail.dispose()
  for (const mesh of [parts.body, parts.fringe, parts.tassels, parts.rope, parts.shadow]) {
    mesh.geometry.dispose()
    ;(mesh.material as Material).dispose()
  }
  // The instance matrices and colours are buffers of their own.
  parts.fringe.dispose()
  parts.tassels.dispose()
}
