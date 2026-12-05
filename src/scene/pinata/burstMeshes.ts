import {
  BufferAttribute,
  Color,
  ConeGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BURST_KINDS, FOIL, type BurstCounts, type BurstKind, type BurstParticle } from './burst'
import { OUT_STRIDE } from './burstSim'
import { noiseGlsl, patchStandard } from './glsl'

/**
 * Every piece is posed in the vertex shader from what the simulation writes
 * for it: where it is, how far it has tumbled, and whether it lies on the
 * floor. In the air it turns about its own axis; on the floor it lies flat.
 */
const poseGlsl = /* glsl */ `
attribute vec3 aAt;
attribute vec2 aTurn;
attribute vec3 aAxis;
attribute vec3 aTint;
attribute vec3 aLook;
varying vec3 vTint;
varying vec3 vLook;
varying vec3 vShape;

vec3 turn(vec3 v, vec3 k, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}
vec3 pose(vec3 v) {
  float seed = aLook.y;
  float a = aTurn.x + seed * 6.2832;
  float rest = aTurn.y * aTurn.y * (3.0 - 2.0 * aTurn.y);
  // The axis wanders as the piece turns: that is the flutter.
  vec3 axis = normalize(aAxis + WOBBLE * vec3(sin(a * 0.83 + seed * 40.0), 0.3 * sin(a * 0.37), cos(a * 0.61 + seed * 17.0)));
  vec3 air = turn(v, axis, a);
  // Lying down: either face up, turned any way round.
  vec3 lying = fract(seed * 13.0) > FACE_UP ? vec3(v.x, -v.y, -v.z) : v;
  lying = turn(lying, vec3(0.0, 1.0, 0.0), seed * 44.0);
  return mix(air, lying, rest);
}`

const fragmentPars = /* glsl */ `
varying vec3 vTint;
varying vec3 vLook;
varying vec3 vShape;
${noiseGlsl}`

/** What every kind shares, after its own look is set: foil is metal, paper lets light through. */
const finishGlsl = /* glsl */ `
  float foil = vLook.z;
  if (foil > 0.5) {
    vec3 q = vShape * 9.0 + vLook.y * 50.0;
    float crumple = abs(vnoise(q) - 0.5) * 2.0;
    normal = bumpNormal(normal, -vViewPosition, crumple, 0.02 * vLook.x);
    metalnessFactor = 1.0;
    roughnessFactor = 0.24 + 0.2 * crumple;
  }
  totalEmissiveRadiance += diffuseColor.rgb * (1.0 - metalnessFactor) * THROUGH;`

type Look = {
  /** How far the tumble axis wanders. */
  wobble: number
  /** Share of pieces that come to rest face up. */
  faceUp: number
  /** Light the paper lets through, as a share of its colour. */
  through: number
  roughness: number
  /** Shapes the vertex before it is posed. Sets `vec3 p` and `vec3 n`. */
  shape?: string
  fragment: string
  extraVertexPars?: string
  extraFragmentPars?: string
}

const LOOKS: Record<BurstKind, Look> = {
  // A piece of the star's skin: crepe rows outside, grey papier-mâché inside, torn at the edge.
  shard: {
    wobble: 0.25,
    faceUp: 0.72,
    through: 0.1,
    roughness: 0.9,
    fragment: /* glsl */ `
      vec2 c = vUv - 0.5;
      float ang = atan(c.y, c.x);
      float s = vLook.y * 60.0;
      // Torn, not cut: a rough polygon of four to six sides with a ragged edge.
      float sides = 4.0 + floor(fract(vLook.y * 5.0) * 3.0);
      float wedge = 6.2832 / sides;
      float rim = 0.36 * cos(wedge * 0.5) / cos(mod(ang + s, wedge) - wedge * 0.5);
      rim *= 1.0 + 0.2 * sin(ang * 2.0 + s * 1.3);
      rim += 0.022 * (vnoise(vec3(vUv * 34.0, s)) - 0.5) + 0.012 * sin(ang * 23.0 + s);
      if (length(c) > rim) discard;
      if (gl_FrontFacing) {
        // Rows of fringe: each one in the shade of the one above, cut into teeth.
        float row = fract(vUv.y * 5.0 + vLook.y);
        float teeth = step(0.5, fract(vUv.x * 22.0 + floor(vUv.y * 5.0 + vLook.y) * 0.37));
        float crinkle = vnoise(vec3(vUv.x * 90.0, vUv.y * 14.0, s));
        diffuseColor.rgb = vTint * mix(0.55, 1.05, smoothstep(0.0, 0.7, row)) * (0.86 + 0.2 * crinkle);
        diffuseColor.rgb *= 1.0 - 0.25 * teeth * step(row, 0.22);
      } else if (vLook.z < 0.5) {
        // Newsprint and paste.
        float blot = vnoise(vec3(vUv * 9.0, s));
        float print = step(0.55, vnoise(vec3(vUv.x * 60.0, vUv.y * 160.0, s))) * step(0.45, blot);
        diffuseColor.rgb = vec3(0.4, 0.34, 0.27) * (0.7 + 0.45 * blot) * (1.0 - 0.35 * print);
      } else {
        diffuseColor.rgb = vTint;
      }`,
  },

  // A wrapped sweet: a glossy striped body between two twists of cellophane.
  candy: {
    wobble: 0.15,
    faceUp: 2,
    through: 0.08,
    roughness: 0.3,
    extraVertexPars: 'attribute float aPart;\nvarying float vPart;',
    shape: 'vPart = aPart;',
    extraFragmentPars: 'varying float vPart;',
    fragment: /* glsl */ `
      vec3 cream = vec3(0.93, 0.89, 0.8);
      if (vPart < 0.5) {
        float striped = step(0.45, fract(vLook.y * 7.0));
        float stripe = smoothstep(0.42, 0.5, abs(fract(vUv.x * 3.0 + vUv.y * 1.5) - 0.5));
        diffuseColor.rgb = mix(vTint, cream, stripe * striped);
        roughnessFactor = 0.2;
      } else {
        // The twist: pleats running out from the knot, paler and thinner than the body.
        float pleat = 0.5 + 0.5 * sin(vUv.x * 6.2832 * 9.0);
        diffuseColor.rgb = mix(vTint, cream, 0.35) * (0.72 + 0.35 * pleat);
        roughnessFactor = 0.34;
        totalEmissiveRadiance += diffuseColor.rgb * 0.14;
      }`,
  },

  // A flake of paper or foil: a rectangle or a disc.
  confetti: {
    wobble: 0.8,
    faceUp: 0.5,
    through: 0.08,
    roughness: 0.62,
    shape: /* glsl */ `
      // A slight curl, so the light runs across it as it turns.
      p.y += (p.x * p.x - 0.08) * (aLook.y - 0.5) * 0.9;
      n = normalize(vec3(-2.0 * p.x * (aLook.y - 0.5) * 0.9, 1.0, 0.0));`,
    fragment: /* glsl */ `
      vec2 c = vUv - 0.5;
      if (fract(vLook.y * 7.0) > 0.62) {
        if (length(c) > 0.5) discard;
      } else if (abs(c.y) > 0.3) discard;
      diffuseColor.rgb = vTint * (gl_FrontFacing ? 1.0 : 0.82);`,
  },

  // A streamer of tissue: it ripples and twists along its length while it is in the air.
  tissue: {
    wobble: 0.45,
    faceUp: 0.5,
    through: 0.16,
    roughness: 0.85,
    shape: /* glsl */ `
      float air = 1.0 - 0.8 * aTurn.y;
      float ph = aTurn.x * 1.6 + p.x * 6.5 + aLook.y * 30.0;
      float amp = 0.07 * air;
      p.y += amp * sin(ph);
      n = normalize(vec3(-amp * 6.5 * cos(ph), 1.0, 0.0));
      float tw = p.x * 2.6 * air * sin(aTurn.x * 0.7 + aLook.y * 9.0);
      p = turn(p, vec3(1.0, 0.0, 0.0), tw);
      n = turn(n, vec3(1.0, 0.0, 0.0), tw);`,
    fragment: /* glsl */ `
      float crinkle = vnoise(vec3(vUv.x * 70.0, vUv.y * 6.0, vLook.y * 40.0));
      diffuseColor.rgb = vTint * (0.82 + 0.3 * crinkle);`,
  },
}

/** One kind's shape, lying in the XZ plane with its face up, one unit across. */
function shapeOf(kind: BurstKind): BufferGeometry {
  if (kind === 'confetti') return new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  if (kind === 'tissue') return new PlaneGeometry(1, 0.1, 12, 1).rotateX(-Math.PI / 2)

  if (kind === 'shard') {
    // A patch of a shell: domed like the ball it came from.
    const g = new PlaneGeometry(1, 1, 5, 5).rotateX(-Math.PI / 2)
    const at = g.attributes.position
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i)
      const z = at.getZ(i)
      at.setY(i, 0.08 - 0.75 * (x * x + z * z))
    }
    g.computeVertexNormals()
    return g
  }

  // The sweet: the body is one unit long, the twists stand out at both ends.
  const part = (g: BufferGeometry, id: number) =>
    g.setAttribute('aPart', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(id), 1))
  const body = part(new SphereGeometry(0.5, 14, 10).scale(1, 0.64, 0.64), 0)
  const twists = [-1, 1].map((side) =>
    part(
      new ConeGeometry(0.34, 0.52, 12, 1, true)
        .translate(0, -0.26, 0)
        .rotateZ((side * Math.PI) / 2)
        .translate(side * 0.44, 0, 0),
      1,
    ),
  )
  const merged = mergeGeometries([body, ...twists])
  body.dispose()
  twists.forEach((g) => g.dispose())
  return merged
}

function materialOf(kind: BurstKind): MeshStandardMaterial {
  const look = LOOKS[kind]
  const material = new MeshStandardMaterial({ side: DoubleSide, roughness: look.roughness })
  material.defines = { USE_UV: '', WOBBLE: look.wobble.toFixed(3), FACE_UP: look.faceUp.toFixed(3), THROUGH: look.through.toFixed(3) }
  patchStandard(material, {
    key: `burst-${kind}`,
    uniforms: {},
    vertexPars: `${poseGlsl}\n${look.extraVertexPars ?? ''}`,
    // Shape, then pose. The normal comes first in the stock shader, so both are worked out there.
    normal: /* glsl */ `
      vec3 p = position;
      vec3 n = normal;
      ${look.shape ?? ''}
      vTint = aTint;
      vLook = aLook;
      vShape = position;
      vec3 objectNormal = normalize(pose(n));`,
    position: 'vec3 transformed = pose(p) * aLook.x + aAt;',
    fragmentPars: `${fragmentPars}\n${look.extraFragmentPars ?? ''}`,
    fragment: `{\n${look.fragment}\n${finishGlsl}\n}`,
  })
  return material
}

export type BurstMeshes = ReturnType<typeof createBurstMeshes>

/**
 * The four kinds of flying piece, one instanced draw each. `out` is the
 * simulation's output array; each mesh reads its own stretch of it.
 */
export function createBurstMeshes(counts: BurstCounts, out: Float32Array) {
  let start = 0
  const kinds = BURST_KINDS.map((kind) => {
    const n = counts[kind]
    const shape = shapeOf(kind)
    const geometry = new InstancedBufferGeometry()
    geometry.index = shape.index
    for (const name of Object.keys(shape.attributes)) geometry.setAttribute(name, shape.attributes[name])

    const moving = new InstancedInterleavedBuffer(out.subarray(start * OUT_STRIDE, (start + n) * OUT_STRIDE), OUT_STRIDE)
    moving.setUsage(DynamicDrawUsage)
    geometry.setAttribute('aAt', new InterleavedBufferAttribute(moving, 3, 0))
    geometry.setAttribute('aTurn', new InterleavedBufferAttribute(moving, 2, 3))
    const axis = new InstancedBufferAttribute(new Float32Array(n * 3), 3)
    const tint = new InstancedBufferAttribute(new Float32Array(n * 3), 3)
    // Size, a number of its own in 0..1, and whether it is foil. Size 0 until the burst.
    const look = new InstancedBufferAttribute(new Float32Array(n * 3), 3)
    geometry.setAttribute('aAxis', axis)
    geometry.setAttribute('aTint', tint)
    geometry.setAttribute('aLook', look)
    // Drawn from the start, at no size, so the shaders are ready when the star bursts.
    geometry.instanceCount = Math.min(1, n)

    const mesh = new Mesh(geometry, materialOf(kind))
    mesh.frustumCulled = false
    mesh.name = `burst-${kind}`
    const entry = { kind, start, n, mesh, geometry, moving, axis, tint, look }
    start += n
    return entry
  })

  const color = new Color()

  return {
    kinds,
    meshes: kinds.map((k) => k.mesh),

    /** Dresses the pieces: `particles` is what `burstParticles` returned for these counts. */
    dress(particles: readonly BurstParticle[]): void {
      for (const k of kinds) {
        for (let i = 0; i < k.n; i++) {
          const p = particles[k.start + i]
          const rate = Math.hypot(p.spin[0], p.spin[1], p.spin[2]) || 1
          k.axis.setXYZ(i, p.spin[0] / rate, p.spin[1] / rate, p.spin[2] / rate)
          color.set(p.color)
          k.tint.setXYZ(i, color.r, color.g, color.b)
          k.look.setXYZ(i, p.scale, ((k.start + i) * 0.754877666) % 1, p.color === FOIL ? 1 : 0)
        }
        k.axis.needsUpdate = true
        k.tint.needsUpdate = true
        k.look.needsUpdate = true
        k.moving.needsUpdate = true
        k.geometry.instanceCount = k.n
      }
    },

    /** The simulation moved: send the new positions. */
    moved(): void {
      for (const k of kinds) k.moving.needsUpdate = true
    },

    dispose(): void {
      for (const k of kinds) {
        k.geometry.dispose()
        k.mesh.material.dispose()
      }
    },
  }
}
