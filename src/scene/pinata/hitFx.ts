import type { Vector3 } from 'three'
import type { Tier } from '../quality'
import { hitScraps, type BurstCounts } from './burst'
import { createFlash } from './burstFlash'
import { createBurstMeshes } from './burstMeshes'
import { FIXED_STEP, createBurstSim, idleBurstSim, spawnBurstSim, stepBurstSim, writeBurstSim } from './burstSim'

/** How many scraps of each kind can be in the air or on the floor at once; a new one takes the place of the oldest. */
const ROOM: Record<Tier, { shard: number; confetti: number; tissue: number }> = {
  high: { shard: 24, confetti: 84, tissue: 16 },
  low: { shard: 14, confetti: 44, tissue: 10 },
}

/** Seconds the spark of a blow takes to fade to a third. */
const SPARK = 0.055

/**
 * What a blow does besides cracking the shell: a spark where the stick
 * lands, and scraps of crepe knocked off, which flutter down and stay on the
 * floor under the star. The scraps are the burst's own pieces (the same
 * shaders, already compiled when the star gives way) in a small simulation
 * of their own that is fed blow by blow.
 */
export function createHitFx(tier: Tier, floor: number) {
  const room = ROOM[tier]
  const counts: BurstCounts = { shard: room.shard, candy: 0, confetti: room.confetti, tissue: room.tissue, glitter: 0 }
  const first = { shard: 0, confetti: room.shard, tissue: room.shard + room.confetti }
  const next = { shard: 0, confetti: 0, tissue: 0 }
  const sim = createBurstSim(room.shard + room.confetti + room.tissue, floor)
  idleBurstSim(sim)
  const meshes = createBurstMeshes(counts, sim.out)
  const flash = createFlash()
  flash.name = 'pinata-spark'
  flash.visible = false
  const origin: [number, number, number] = [0, 0, 0]
  let owed = 0
  let spark = 0
  let force = 1

  return {
    sim,
    objects: [...meshes.meshes, flash],

    /**
     * A blow has landed. `seed` and `damage` are the room's; `at` is where on
     * the ball (a unit vector in the star's axes), `centre` and `point` the
     * centre of the star and the point of impact in the world, `side` the way
     * the stick was going, `core` the colours of the ball. `heavy` (0..1)
     * makes the spark of the last blows larger.
     */
    hit(
      seed: number,
      damage: number,
      at: readonly [number, number, number],
      side: number,
      centre: Vector3,
      point: Vector3,
      core: readonly string[],
      heavy: number,
    ): void {
      origin[0] = centre.x
      origin[1] = centre.y
      origin[2] = centre.z
      const scraps = hitScraps(seed, damage, at, side, core)
      let flakes = 0
      for (const scrap of scraps) {
        const kind = scrap.kind as 'shard' | 'confetti' | 'tissue'
        // Half the flakes on the low tier.
        if (tier === 'low' && kind === 'confetti' && flakes++ % 2 === 1) continue
        const slot = first[kind] + (next[kind]++ % room[kind])
        spawnBurstSim(sim, slot, scrap, origin)
        meshes.dressOne(slot, scrap)
      }
      flash.position.copy(point)
      spark = 1
      force = 0.7 + 0.15 * damage + 0.5 * heavy
    },

    /** `scene` seconds for the scraps (they slow with the burst), `real` seconds for the spark. */
    update(scene: number, real: number, turn: number): void {
      if (sim.awake > 0) {
        owed += scene
        while (owed >= FIXED_STEP) {
          stepBurstSim(sim)
          owed -= FIXED_STEP
        }
        writeBurstSim(sim, owed / FIXED_STEP)
        meshes.moved()
      }

      if (spark > 0) {
        spark *= Math.exp(-real / SPARK)
        if (spark < 0.01) spark = 0
        const u = flash.material.uniforms
        const size = 1.1 * force
        u.uSize.value = size
        u.uCore.value = 7 * spark * force
        // A core about 5 cm across, whatever the size of the quad.
        u.uCoreTight.value = 70 * force * force
        u.uHalo.value = 0.9 * spark
        u.uRingGain.value = 0
        u.uRays.value = 1.6 * spark
        u.uRayFall.value = 4.5
        u.uRayEdge.value = 1
        u.uSpin.value = turn
        flash.visible = spark > 0
      }
    },

    dispose(): void {
      meshes.dispose()
      flash.geometry.dispose()
      flash.material.dispose()
    },
  }
}
export type HitFx = ReturnType<typeof createHitFx>
