import { useFrame } from '@react-three/fiber'
import { useEffect, useImperativeHandle, useMemo, useRef, type JSX, type Ref } from 'react'
import { MathUtils, type Matrix4, type PointLight } from 'three'
import { getQualityTier, tierSettings } from '../quality'
import { timeScale } from '../slowmo'
import { NO_SHADOW_LAYER } from '../Stage'
import { sceneTheme } from '../theme'
import { burstCounts, burstParticles } from './burst'
import { createFlash } from './burstFlash'
import { createBurstMeshes } from './burstMeshes'
import { FIXED_STEP, createBurstSim, loadBurstSim, stepBurstSim, writeBurstSim } from './burstSim'

export type BurstHandle = {
  /** The star gives way. `star` is its world matrix at that moment. */
  fire(seed: number, star: Matrix4): void
}

/** Where the warm light of the reveal stands: in front of the polaroid, above and to the left. */
const REVEAL_LIGHT = [-0.9, 2.2, 2.8] as const
const REVEAL_INTENSITY = 7

/**
 * What flies when the star bursts: skin, sweets, confetti and tissue, with
 * the flash at the core. Mounted from the start and empty until `fire`.
 *
 * The pieces come from `burstParticles(seed)` alone and move in fixed steps
 * of scene time (`timeScale`), so every device sees the same burst. `reveal`
 * turns the light of the burst into the warm light the gift is read by.
 */
export function Burst(p: { ref?: Ref<BurstHandle>; reveal: boolean }): JSX.Element {
  const light = useRef<PointLight>(null)

  const parts = useMemo(() => {
    const counts = burstCounts(tierSettings[getQualityTier()].particleScale)
    const total = counts.shard + counts.candy + counts.confetti + counts.tissue
    const sim = createBurstSim(total)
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
      /** Scene time not yet simulated. */
      owed: 0,
      /** Real seconds since the burst. */
      real: 0,
      /** How far the light has gone over to the reveal, 0..1. */
      warm: 0,
      x: 0,
      y: 0,
      z: 0,
    }),
    [],
  )

  useImperativeHandle(
    p.ref,
    () => ({
      fire(seed, star) {
        const particles = burstParticles(seed, parts.counts)
        loadBurstSim(parts.sim, particles, star.elements)
        parts.meshes.dress(particles)
        state.fired = true
        state.owed = 0
        state.real = 0
        state.x = star.elements[12]
        state.y = star.elements[13]
        state.z = star.elements[14]
        parts.flash.position.set(state.x, state.y, state.z)
        parts.flash.material.uniforms.uSize.value = 5
      },
    }),
    [parts, state],
  )

  const reveal = useRef(p.reveal)
  reveal.current = p.reveal

  useFrame((_, delta) => {
    if (!state.fired) return
    const real = Math.min(delta, 1 / 30)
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
    u.uCore.value = 16 * Math.exp(-r / 0.07) + 3 * Math.exp(-s / 0.07)
    u.uHalo.value = 1.6 * Math.exp(-r / 0.1) + 0.3 * Math.exp(-s / 0.1)
    u.uRing.value = 0.1 + s * 2.2
    u.uRingGain.value = 0.55 * Math.exp(-s / 0.07)
    flash.visible = u.uCore.value + u.uHalo.value > 0.004

    if (light.current) {
      state.warm = MathUtils.damp(state.warm, reveal.current ? 1 : 0, 3, real)
      const w = state.warm
      light.current.position.set(
        MathUtils.lerp(state.x, REVEAL_LIGHT[0], w),
        MathUtils.lerp(state.y, REVEAL_LIGHT[1], w),
        MathUtils.lerp(state.z + 0.5, REVEAL_LIGHT[2], w),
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
