import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, type JSX } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
  type PerspectiveCamera,
} from 'three'
import { tagAnchor } from '../anchors'
import { KNOT_Y } from '../box/Ribbon'
import { NO_SHADOW_LAYER } from '../GroundShadow'
import { studioAlbedo } from '../theme'
import { hang } from './catenary'

/** Half the thickness of the twine: about 4 mm across on a gift this size. */
const RADIUS = 0.0105
/** How much longer the twine is than the straight line between its ends: enough to hang, not to droop onto the lid. */
const SLACK = 0.016
/** The twine is tied on top of the ribbon's knot, in the middle of the bow, on the axis the gift turns about. */
const TIED_AT = new Vector3(0, KNOT_Y + 0.05, 0)
/** The tag lies nearer the camera than the gift: its end of the twine comes this far forward. */
const TAG_NEARER = 0.9
/** One red band and one white, along the twine, in world units. */
const STRIPE = 0.036
/** How far the middle of the twine swings, in world units. */
const SWAY = 0.014

const forward = new Vector3()
const ray = new Vector3()
const end = new Vector3()
const level = new Vector3()
const side = new Vector3()
const tangent = new Vector3()
const lift = new Vector3()
const at = new Vector3()
const before = new Vector3()
const after = new Vector3()

/**
 * The baker's twine of the landing page: a real length of red-and-white twine in the scene, tied
 * to the knot of the bow and running to the eyelet of the page's tag.
 *
 * - The bow end is on the turntable's axis, on top of the ribbon's knot, so it stays put while the
 *   gift turns under it; the loops of the bow pass in front of it and hide it as they should.
 * - The tag end is wherever the page says its eyelet is (`tagAnchor`), put back into the scene a
 *   little nearer the camera than the gift. The tag is laid over the canvas, so the twine runs in
 *   behind it and shows again through the hole of the eyelet.
 * - Between the two it hangs as a string does (a catenary), and sways a little; not at all under
 *   reduced motion (`still`).
 *
 * One small mesh, rebuilt only when an end moves; the sway is in the vertex shader. `low` gives
 * it fewer segments and three sides.
 */
export function TagTwine(p: { low: boolean; still: boolean }): JSX.Element {
  const parts = useMemo(() => {
    const along = p.low ? 28 : 56
    const round = p.low ? 3 : 6
    const count = (along + 1) * (round + 1)
    const position = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage)
    const normal = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage)
    const uv = new BufferAttribute(new Float32Array(count * 2), 2).setUsage(DynamicDrawUsage)
    const index: number[] = []
    for (let i = 0; i < along; i++) {
      for (let j = 0; j < round; j++) {
        const a = i * (round + 1) + j
        const b = a + round + 1
        index.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', position)
    geometry.setAttribute('normal', normal)
    geometry.setAttribute('uv', uv)
    geometry.setIndex(index)

    const uniforms = {
      uRed: { value: studioAlbedo('#C7352B', 1.2, 0.02) },
      uWhite: { value: new Color('#F3EDE0') },
      uStripe: { value: STRIPE },
      uTime: { value: 0 },
      uLength: { value: 1 },
      uSway: { value: new Vector3() },
    }
    const material = new MeshStandardMaterial({ roughness: 0.85 })
    material.defines = { USE_UV: '' }
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uLength;\nuniform vec3 uSway;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          // Both ends are tied; the middle swings a little across the way the twine runs.
          float slack = sin(3.14159 * clamp(uv.x / uLength, 0.0, 1.0));
          transformed += uSway * (slack * (sin(uTime * 0.83) + 0.45 * sin(uTime * 1.37 + 1.3)));`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRed;\nuniform vec3 uWhite;\nuniform float uStripe;')
        .replace(
          '#include <color_fragment>',
          /* glsl */ `#include <color_fragment>
          // Two strands twisted together: the colour winds round the twine as it goes along it.
          float turn = vUv.x / uStripe + vUv.y;
          float band = smoothstep(0.42, 0.58, abs(fract(turn) - 0.5) * 2.0);
          // The groove between the strands is a little darker.
          float groove = 0.78 + 0.22 * smoothstep(0.0, 0.3, abs(fract(turn * 2.0) - 0.5) * 2.0);
          diffuseColor.rgb = mix(uRed, uWhite, band) * groove;`,
        )
    }

    const cord = new Mesh(geometry, material)
    cord.frustumCulled = false
    // The knot it ends in: a small turn of the same twine on top of the ribbon's knot.
    const knot = new Mesh(new SphereGeometry(RADIUS * 2.1, p.low ? 8 : 12, p.low ? 6 : 8), material)
    knot.position.copy(TIED_AT)
    knot.scale.set(1.25, 0.8, 1)
    const group = new Group()
    group.add(cord, knot)
    group.visible = false
    for (const mesh of [cord, knot]) {
      mesh.layers.set(NO_SHADOW_LAYER)
      mesh.raycast = () => undefined
    }
    return { group, geometry, material, knot, uniforms, along, round, curve: new Float32Array((along + 1) * 2), last: new Vector3(1e9, 0, 0) }
  }, [p.low])

  useEffect(
    () => () => {
      parts.geometry.dispose()
      parts.knot.geometry.dispose()
      parts.material.dispose()
    },
    [parts],
  )

  useFrame(({ camera }, delta) => {
    const tag = tagAnchor.get()
    if (!tag.visible) {
      parts.group.visible = false
      return
    }
    // Where the eyelet is in the scene: on the line of sight through it, a little nearer than the gift.
    const cam = camera as PerspectiveCamera
    cam.updateMatrixWorld()
    cam.getWorldDirection(forward)
    ray.set(tag.x * 2 - 1, 1 - tag.y * 2, 0.5).unproject(cam).sub(cam.position).normalize()
    const depth = at.copy(TIED_AT).sub(cam.position).dot(forward) - TAG_NEARER
    end.copy(cam.position).addScaledVector(ray, depth / ray.dot(forward))

    if (end.distanceToSquared(parts.last) > 1e-8) {
      parts.last.copy(end)
      lay(parts, end)
    }
    if (!p.still) parts.uniforms.uTime.value += Math.min(delta, 0.1)
    parts.group.visible = true
  })

  return <primitive object={parts.group} />
}

/** Point `i` of the hanging curve, in the scene: `level` is the way the twine runs on the level. */
function point(curve: Float32Array, i: number, out: Vector3): Vector3 {
  return out.copy(TIED_AT).addScaledVector(level, curve[i * 2]).setY(TIED_AT.y + curve[i * 2 + 1])
}

/** Lays the twine from the knot of the bow to `to`: a hanging curve in the upright plane through both. */
function lay(
  parts: { geometry: BufferGeometry; along: number; round: number; curve: Float32Array; uniforms: { uLength: { value: number }; uSway: { value: Vector3 } } },
  to: Vector3,
): void {
  const { along, round, curve } = parts
  level.set(to.x - TIED_AT.x, 0, to.z - TIED_AT.z)
  const span = level.length()
  if (span > 1e-6) level.divideScalar(span)
  else level.set(1, 0, 0)
  const rise = to.y - TIED_AT.y
  const length = hang(span, rise, Math.hypot(span, rise) * (1 + SLACK), along, curve)
  // Across the plane the twine hangs in: the way it swings, and one of the two directions its thickness is measured in.
  side.set(-level.z, 0, level.x)
  parts.uniforms.uLength.value = length
  parts.uniforms.uSway.value.copy(side).multiplyScalar(SWAY).setY(SWAY * 0.25)

  const position = parts.geometry.attributes.position as BufferAttribute
  const normal = parts.geometry.attributes.normal as BufferAttribute
  const uv = parts.geometry.attributes.uv as BufferAttribute
  let run = 0
  for (let i = 0; i <= along; i++) {
    point(curve, i, at)
    point(curve, Math.max(0, i - 1), before)
    point(curve, Math.min(along, i + 1), after)
    if (i) run += at.distanceTo(before)
    tangent.subVectors(after, before).normalize()
    lift.crossVectors(side, tangent).normalize()
    for (let j = 0; j <= round; j++) {
      const angle = (j / round) * Math.PI * 2
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      const k = i * (round + 1) + j
      const nx = side.x * c + lift.x * s
      const ny = side.y * c + lift.y * s
      const nz = side.z * c + lift.z * s
      position.setXYZ(k, at.x + nx * RADIUS, at.y + ny * RADIUS, at.z + nz * RADIUS)
      normal.setXYZ(k, nx, ny, nz)
      uv.setXY(k, run, j / round)
    }
  }
  position.needsUpdate = true
  normal.needsUpdate = true
  uv.needsUpdate = true
}
