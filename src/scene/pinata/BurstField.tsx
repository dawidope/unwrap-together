import { useFrame } from '@react-three/fiber'
import { useEffect, useImperativeHandle, useMemo, useRef, type JSX, type Ref } from 'react'
import { MathUtils, type Matrix4, type PointLight, type Vector3 } from 'three'
import { getQualityTier, tierSettings } from '../quality'
import { timeScale } from '../slowmo'
import { FLOOR_Y, NO_SHADOW_LAYER } from '../Stage'
import { sceneTheme } from '../theme'
import { burstCounts, burstParticles } from './burst'
import { createFlash } from './burstFlash'
import { createBurstMeshes } from './burstMeshes'
import { FIXED_STEP, createBurstSim, loadBurstSim, stepBurstSim, writeBurstSim } from './burstSim'
import { burstChunks, launchPiece, stepPieces, writePieces, type ChunkLaunch, type PieceRig } from './pieces'
import { POINTS } from './star'

export type BurstHandle = {
  /**
   * The burst is coming, with this seed: works out the pieces now, puts
   * them at their start and sends them to the card, undrawn, so the frame of
   * the break has nothing left to do but show them. `fire` does it itself if
   * nobody asked.
   */
  prepare(seed: number): void
  /**
   * The moment before: light gathers at `at` (the centre of the star, where
   * it hangs just now) and pushes out through the splits. `k` runs from 0
   * to 1 over the build-up; `turn` is the angle of the beams, in radians.
   */
  charge(k: number, at: Vector3, turn: number): void
  /** The star gives way. The seed is all there is to it. */
  fire(seed: number): void
}

/** The cones of the star, which fly as whole pieces: their simulation, and where it writes for the star's meshes. */
export type BurstPieces = { rig: PieceRig; matrices: Matrix4[]; hang: Vector3[] }

/**
 * The lights coming back up, warmer: a lamp close to where the polaroid
 * lands, in front of it, above and to the left.
 */
const REVEAL_LIGHT = [-0.75, 1.75, 1.7] as const
const REVEAL_INTENSITY = 20

/**
 * What flies when the star bursts: skin, sweets, confetti, tissue and gold
 * dust, with the flash at the core, and the seven cones as whole pieces
 * (`pieces`; the star's own meshes draw them). Mounted from the start and
 * empty until `fire`.
 *
 * The pieces come from `burstParticles(seed)` and `burstChunks(seed)` alone
 * and move in fixed steps of scene time (`timeScale`), so every device sees
 * the same burst. They start around `origin`, where the star hangs at rest,
 * whatever the star was doing on this screen. A cone that fell off earlier
 * stays where it lies. `reveal` turns the light of the burst into the warm
 * light the gift is read by.
 */
export function Burst(p: {
  ref?: Ref<BurstHandle>
  origin: readonly [number, number, number]
  reveal: boolean
  /** The colours of the star's ball, from the top: its shards are of these. */
  core?: readonly string[]
  pieces?: BurstPieces
}): JSX.Element {
  const light = useRef<PointLight>(null)
  const coreRef = useRef(p.core)
  coreRef.current = p.core

  const parts = useMemo(() => {
    const counts = burstCounts(tierSettings[getQualityTier()].particleScale)
    const total = counts.shard + counts.candy + counts.confetti + counts.tissue + counts.glitter
    const sim = createBurstSim(total, FLOOR_Y)
    const meshes = createBurstMeshes(counts, sim.out)
    const flash = createFlash()
    for (const mesh of [...meshes.meshes, flash]) mesh.layers.set(NO_SHADOW_LAYER)
    return { counts, sim, meshes, flash }
  }, [])

  useEffect(
    () => () => {
      parts.meshes.dispose()
      parts.flash.geometry.dispose()
      parts.flash.material.dispose()
    },
    [parts],
  )

  const state = useMemo(
    () => ({
      fired: false,
      /** The pieces have not been shown yet: the first picture is the start itself, on every device. */
      fresh: false,
      /** Scene time not yet simulated. */
      owed: 0,
      /** Real seconds since the burst. */
      real: 0,
      /** How far the light has gone over to the reveal, 0..1. */
      warm: 0,
      /** The pieces of the burst to come, once they have been worked out. */
      ready: null as { seed: number; chunks: ChunkLaunch[] } | null,
    }),
    [],
  )
  const [x, y, z] = p.origin
  const pieces = useRef(p.pieces)
  pieces.current = p.pieces
  // The star as it hangs at rest, unturned: where every cone starts from.
  const atRest = useMemo(() => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1], [x, y, z])

  useImperativeHandle(
    p.ref,
    () => ({
      prepare(seed) {
        if (state.fired || state.ready?.seed === seed) return
        const particles = burstParticles(seed, parts.counts, coreRef.current)
        state.ready = { seed, chunks: burstChunks(seed) }
        loadBurstSim(parts.sim, particles, [x, y, z])
        parts.meshes.dress(particles, false)
        parts.meshes.glow.uGlowAt.value.set(x, y, z)
      },
      charge(k, at, turn) {
        if (state.fired) return
        const u = parts.flash.material.uniforms
        const size = 1.7 + 1.5 * k
        parts.flash.position.copy(at)
        parts.flash.visible = k > 0
        u.uSize.value = size
        u.uCore.value = 2.4 * k * k
        u.uCoreTight.value = 90 * (size / 5) ** 2
        u.uHalo.value = 0.5 * k
        u.uRingGain.value = 0
        u.uRays.value = 1.7 * k * k
        u.uRayFall.value = 5 - 2.2 * k
        u.uRayEdge.value = 1
        u.uSpin.value = turn
        if (light.current) {
          light.current.position.set(at.x, at.y, at.z + 0.5)
          light.current.intensity = 7 * k * k
        }
      },
      fire(seed) {
        if (state.fired) return
        this.prepare(seed)
        const { chunks } = state.ready!
        parts.meshes.show()
        const rig = pieces.current?.rig
        if (rig) {
          for (let i = 0; i < POINTS; i++) if (!rig.loose[i]) launchPiece(rig, i, atRest, chunks[i])
        }
        state.fired = true
        state.fresh = true
        state.owed = 0
        state.real = 0
        parts.flash.position.set(x, y, z)
      },
    }),
    [parts, state, x, y, z, atRest],
  )

  const reveal = useRef(p.reveal)
  reveal.current = p.reveal

  useFrame((_, delta) => {
    if (!state.fired) return
    // The frame that first shows the pieces shows them at time zero, however long it took to come.
    const real = state.fresh ? 0 : Math.min(delta, 1 / 30)
    state.fresh = false
    const { sim, meshes, flash } = parts

    // Scene time is paid out in fixed steps; what is left over places the picture between two of them.
    const rig = pieces.current
    const flying = rig ? rig.rig.awake > 0 : false
    if (sim.awake > 0 || flying) {
      state.owed += real * timeScale.value
      while (state.owed >= FIXED_STEP) {
        if (sim.awake > 0) stepBurstSim(sim)
        else sim.time += FIXED_STEP
        if (rig) stepPieces(rig.rig)
        state.owed -= FIXED_STEP
      }
      writeBurstSim(sim, state.owed / FIXED_STEP)
      meshes.moved()
    }
    if (rig) writePieces(rig.rig, state.owed / FIXED_STEP, rig.matrices, rig.hang)

    // The flash is over in a blink of real time; its ember, the ring and the beams live in scene time,
    // so the slow motion holds them.
    state.real += real
    const r = state.real
    const s = sim.time + state.owed
    const u = flash.material.uniforms
    const core = 16 * Math.exp(-r / 0.07) + 3 * Math.exp(-s / 0.07)
    const halo = 1.6 * Math.exp(-r / 0.1) + 0.35 * Math.exp(-s / 0.16)
    const ringGain = 0.6 * Math.exp(-s / 0.085)
    const ringRadius = 0.25 + s * 5.5
    const rays = 2.4 * Math.exp(-r / 0.14) + 0.7 * Math.exp(-s / 0.12)
    // The quad is only as large as the light that is left: wide for the first
    // blink, then the ring's width while it runs, then just the ember. It is
    // the one thing in the burst that can fill a phone's screen. The beams
    // are the dear part of it, so they are worked out only inside a disc of
    // their own, which draws in as they fade.
    const beams = rays > 0.05 ? 1.6 + 1.8 * Math.min(1, rays / 0.7) : 0
    const size = Math.max(1.2 + 3.8 * Math.exp(-r / 0.3), ringGain > 0.015 ? ringRadius * 2.3 + 0.3 : 0, beams)
    u.uSize.value = size
    u.uCore.value = core
    u.uCoreTight.value = 90 * (size / 5) ** 2
    u.uHalo.value = halo
    u.uRing.value = ringRadius / (size / 2)
    u.uRingThin.value = 75 * (size / 5)
    u.uRingGain.value = ringGain > 0.015 ? ringGain : 0
    u.uRays.value = rays > 0.05 ? rays - 0.05 : 0
    // The beams die away over a quarter of their disc, in world units, whatever the quad's size.
    u.uRayEdge.value = beams / size
    u.uRayFall.value = beams > 0 ? (2.2 * size) / beams : 3
    u.uSpin.value = 0.9 + s * 2.2 + r * 0.12
    flash.visible = core + halo + ringGain + rays > 0.02
    // Paper near the heart of the burst glows like a lantern while the ember lasts.
    meshes.glow.uGlow.value = 4 * Math.exp(-r / 0.12) + 1.7 * Math.exp(-s / 0.3)

    if (light.current) {
      state.warm = MathUtils.damp(state.warm, reveal.current ? 1 : 0, 3, real)
      const w = state.warm
      light.current.position.set(
        MathUtils.lerp(x, REVEAL_LIGHT[0], w),
        MathUtils.lerp(y, REVEAL_LIGHT[1], w),
        MathUtils.lerp(z + 0.5, REVEAL_LIGHT[2], w),
      )
      light.current.intensity = 34 * Math.exp(-r / 0.1) + 7 * Math.exp(-s / 0.3) + REVEAL_INTENSITY * w
    }
  })

  return (
    <>
      {parts.meshes.meshes.map((mesh) => (
        <primitive key={mesh.name} object={mesh} />
      ))}
      <primitive object={parts.flash} />
      {/* Always in the scene, dark until the burst, so no shader is rebuilt when it comes on. */}
      <pointLight ref={light} color={sceneTheme.lidLight} intensity={0} decay={2} />
    </>
  )
}
