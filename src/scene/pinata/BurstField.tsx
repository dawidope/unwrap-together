import { useFrame } from '@react-three/fiber'
import { useEffect, useImperativeHandle, useMemo, useRef, type JSX, type Ref } from 'react'
import { MathUtils, type PointLight } from 'three'
import { getQualityTier, tierSettings } from '../quality'
import { timeScale } from '../slowmo'
import { FLOOR_Y, NO_SHADOW_LAYER } from '../Stage'
import { sceneTheme } from '../theme'
import { burstCounts, burstParticles } from './burst'
import { createFlash } from './burstFlash'
import { createBurstMeshes } from './burstMeshes'
import { FIXED_STEP, createBurstSim, loadBurstSim, stepBurstSim, writeBurstSim } from './burstSim'

export type BurstHandle = {
  /** The star gives way. The seed is all there is to it. */
  fire(seed: number): void
}

/**
 * The lights coming back up, warmer: a lamp close to where the polaroid
 * lands, in front of it, above and to the left.
 */
const REVEAL_LIGHT = [-0.75, 1.75, 1.7] as const
const REVEAL_INTENSITY = 20

/**
 * What flies when the star bursts: skin, sweets, confetti and tissue, with
 * the flash at the core. Mounted from the start and empty until `fire`.
 *
 * The pieces come from `burstParticles(seed)` alone and move in fixed steps
 * of scene time (`timeScale`), so every device sees the same burst. They
 * start around `origin`, where the star hangs at rest, whatever the star was
 * doing on this screen. `reveal` turns the light of the burst into the warm
 * light the gift is read by.
 */
export function Burst(p: {
  ref?: Ref<BurstHandle>
  origin: readonly [number, number, number]
  reveal: boolean
  /** The colours of the star's ball, from the top: its shards are of these. */
  core?: readonly string[]
}): JSX.Element {
  const light = useRef<PointLight>(null)
  const coreRef = useRef(p.core)
  coreRef.current = p.core

  const parts = useMemo(() => {
    const counts = burstCounts(tierSettings[getQualityTier()].particleScale)
    const total = counts.shard + counts.candy + counts.confetti + counts.tissue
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
    }),
    [],
  )
  const [x, y, z] = p.origin

  useImperativeHandle(
    p.ref,
    () => ({
      fire(seed) {
        const particles = burstParticles(seed, parts.counts, coreRef.current)
        loadBurstSim(parts.sim, particles, [x, y, z])
        parts.meshes.dress(particles)
        state.fired = true
        state.fresh = true
        state.owed = 0
        state.real = 0
        parts.flash.position.set(x, y, z)
      },
    }),
    [parts, state, x, y, z],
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
    if (sim.awake > 0) {
      state.owed += real * timeScale.value
      while (state.owed >= FIXED_STEP) {
        stepBurstSim(sim)
        state.owed -= FIXED_STEP
      }
      writeBurstSim(sim, state.owed / FIXED_STEP)
      meshes.moved()
    }

    // The flash is over in a blink of real time; its ember and the ring live in scene time.
    state.real += real
    const r = state.real
    const s = sim.time + state.owed
    const u = flash.material.uniforms
    const core = 16 * Math.exp(-r / 0.07) + 3 * Math.exp(-s / 0.07)
    const halo = 1.6 * Math.exp(-r / 0.1) + 0.3 * Math.exp(-s / 0.1)
    const ringGain = 0.55 * Math.exp(-s / 0.05)
    const ringRadius = 0.25 + s * 5.5
    // The quad is only as large as the light that is left: wide for the first
    // blink, then the ring's width while it runs, then just the ember.
    const size = Math.max(1.2 + 3.8 * Math.exp(-r / 0.3), ringGain > 0.015 ? ringRadius * 2.3 + 0.3 : 0)
    u.uSize.value = size
    u.uCore.value = core
    u.uCoreTight.value = 90 * (size / 5) ** 2
    u.uHalo.value = halo
    u.uRing.value = ringRadius / (size / 2)
    u.uRingThin.value = 60 * (size / 5)
    u.uRingGain.value = ringGain > 0.015 ? ringGain : 0
    flash.visible = core + halo + ringGain > 0.02

    if (light.current) {
      state.warm = MathUtils.damp(state.warm, reveal.current ? 1 : 0, 3, real)
      const w = state.warm
      light.current.position.set(
        MathUtils.lerp(x, REVEAL_LIGHT[0], w),
        MathUtils.lerp(y, REVEAL_LIGHT[1], w),
        MathUtils.lerp(z + 0.5, REVEAL_LIGHT[2], w),
      )
      light.current.intensity = 34 * Math.exp(-r / 0.1) + 5 * Math.exp(-s / 0.16) + REVEAL_INTENSITY * w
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
