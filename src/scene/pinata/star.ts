import {
  BufferAttribute,
  Color,
  DoubleSide,
  ConeGeometry,
  CylinderGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Look } from '../../looks'
import { sceneTheme } from '../theme'
import { crackGlsl } from './cracks'
import { juteGlsl, noiseGlsl, patchStandard } from './glsl'

/** Crepe colours, one per cone. They exist only on the piñata. */
export const CREPE = ['#C92C6D', '#E9A21E', '#17928F', '#C9372C', '#2B55A8', '#2F8B57', '#E26A2C'] as const

export const POINTS = 7
/** Radius of the papier-mâché ball, in world units. */
export const CORE_R = 0.3
/** Radius of a cone where it meets the ball. */
export const CONE_R = 0.135
/** Distance from the centre of the star to the base and to the tip of a cone. */
export const BASE_D = 0.22
export const TIP_D = 0.77
/** Share of a cone's length, from the tip, wrapped in gold foil. */
export const FOIL_FROM = 0.74
/** Height above the centre at which the rope is tied. */
export const ATTACH = CORE_R + 0.085

/** The parts the star comes apart into: the seven cones, then the ball (with the knot the rope is tied to). */
export const PIECES = POINTS + 1
export const BALL = POINTS

/**
 * Unit vectors along the seven cones, in the plane facing the camera.
 * No cone points straight up: that is where the rope is.
 */
export const CONE_DIRS: readonly Vector3[] = Array.from({ length: POINTS }, (_, k) => {
  const a = ((k + 0.5) / POINTS) * Math.PI * 2
  return new Vector3(Math.sin(a), Math.cos(a), 0)
})

/** Everything that moves the star's materials. One object, shared by all of them. */
export function createStarUniforms(crackMap: Texture) {
  return {
    uTime: { value: 0 },
    /** The shared wind, 0..1. */
    uWind: { value: 0 },
    /** Shiver of the fringe after a hit, 1 falling to 0. */
    uFlutter: { value: 0 },
    /** How the air pushes the fringe as the star moves, in the star's own space. */
    uInertia: { value: new Vector3() },
    uCrackMap: { value: crackMap },
    /** total / PINATA_HP. */
    uDamage: { value: 0 },
    /** Brightness of the light inside. */
    uLeak: { value: 0 },
    uLid: { value: new Color(sceneTheme.lidLight) },
    uCoreRadius: { value: CORE_R },
    /**
     * Where each part of the star is: its own axes to the world. While the
     * star is whole they are all the star's world matrix; a part that has
     * come off has its own. The star's meshes are placed by these, not by
     * the scene graph.
     */
    uPiece: { value: Array.from({ length: PIECES }, () => new Matrix4()) },
    /** Per cone: the direction its tassel hangs in, in world space. */
    uHang: { value: Array.from({ length: POINTS }, () => new Vector3(0, -1, 0)) },
  }
}
export type StarUniforms = ReturnType<typeof createStarUniforms>

const BODY_CORE = 0
const BODY_CONE = 1
const BODY_JUTE = 2

/** Tags a geometry with one colour and one kind, and drops what the merge does not need. */
function tag(g: BufferGeometry, color: string, kind: number, piece: number): BufferGeometry {
  const n = g.attributes.position.count
  const c = new Color(color)
  const colors = new Float32Array(n * 3)
  const kinds = new Float32Array(n).fill(kind)
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3)
  g.setAttribute('color', new BufferAttribute(colors, 3))
  g.setAttribute('aKind', new BufferAttribute(kinds, 1))
  g.setAttribute('aPiece', new BufferAttribute(new Float32Array(n).fill(piece), 1))
  return g
}

/**
 * What is under the fringe, as one mesh: the ball, the seven cones with their
 * foil tips, and the jute loop and knot the rope is tied to.
 */
export function createBody(u: StarUniforms, look: Pick<Look, 'core'>): Mesh {
  // The ball under its fringe: the look's core colour, in the shade of the crepe over it.
  const under = `#${new Color(look.core).multiplyScalar(0.3).getHexString()}`
  const parts: BufferGeometry[] = [tag(new SphereGeometry(CORE_R, 40, 28), under, BODY_CORE, BALL)]

  const length = TIP_D - BASE_D
  CONE_DIRS.forEach((dir, k) => {
    const cone = new ConeGeometry(CONE_R, length, 28, 8, true)
    cone.translate(0, BASE_D + length / 2, 0).rotateZ(-Math.atan2(dir.x, dir.y))
    parts.push(tag(cone, CREPE[k], BODY_CONE, k))
  })

  const loop = new TorusGeometry(0.03, 0.0075, 8, 20).translate(0, ATTACH - 0.03, 0)
  const knot = new CylinderGeometry(0.017, 0.015, 0.04, 10, 1).translate(0, ATTACH + 0.012, 0)
  parts.push(tag(loop, '#FFFFFF', BODY_JUTE, BALL), tag(knot, '#FFFFFF', BODY_JUTE, BALL))

  const geometry = mergeGeometries(parts)
  parts.forEach((g) => g.dispose())

  // Two-sided: a cone that has come off shows its inside.
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: DoubleSide })
  material.defines = { USE_UV: '' }
  patchStandard(material, {
    key: 'pinata-body',
    uniforms: { ...u, uFoil: { value: new Color('#E8BC62') } },
    vertexPars: /* glsl */ `
      attribute float aKind;
      attribute float aPiece;
      uniform mat4 uPiece[${PIECES}];
      varying float vKind;
      varying vec3 vLocal;`,
    vertexEnd: /* glsl */ `
      vKind = aKind;
      vLocal = position;`,
    piece: 'aPiece',
    fragmentPars: /* glsl */ `
      uniform vec3 uFoil;
      varying float vKind;
      varying vec3 vLocal;
      ${noiseGlsl}
      ${juteGlsl}
      ${crackGlsl}`,
    fragment: /* glsl */ `{
      if (vKind > 1.5) {
        diffuseColor.rgb = jute(vec2(vUv.x, vUv.y * 2.0), vLocal);
      } else if (vKind > 0.5 && !gl_FrontFacing) {
        // The inside of a cone: newsprint and paste.
        float blot = vnoise(vLocal * 30.0);
        float print = step(0.55, vnoise(vec3(vUv.x * 90.0, vUv.y * 60.0, 3.0))) * step(0.45, blot);
        diffuseColor.rgb = vec3(0.4, 0.34, 0.27) * (0.7 + 0.45 * blot) * (1.0 - 0.35 * print);
      } else if (vKind > 0.5) {
        // A cone: crepe, in shade under its fringe, and crumpled gold foil at the tip.
        float t = vUv.y;
        float foil = smoothstep(0.0, 0.01, t - ${FOIL_FROM} + 0.012 * sin(vUv.x * 44.0));
        vec3 q = vLocal * 70.0;
        float crumple = abs(vnoise(q) - 0.5) * 2.0 + 0.5 * abs(vnoise(q * 2.3 + 7.0) - 0.5);
        normal = normalize(mix(normal, bumpNormal(normal, -vViewPosition, crumple, 0.011), foil));
        vec3 crepe = diffuseColor.rgb * mix(0.7, 0.9, smoothstep(0.5, ${FOIL_FROM}, t));
        diffuseColor.rgb = mix(crepe, uFoil, foil);
        metalnessFactor = foil;
        roughnessFactor = mix(roughnessFactor, 0.27 + 0.2 * crumple * crumple, foil);
      }

      // Cracks: a dark tear in the shell and the light inside showing through it.
      vec2 crack = crackSample(vLocal);
      float edge = crackEdge();
      float open = crackOpen(crack.x);
      float torn = smoothstep(edge - 0.2, edge + 0.1, crack.x);
      diffuseColor.rgb *= 1.0 - 0.96 * torn;
      roughnessFactor = mix(roughnessFactor, 1.0, torn);
      metalnessFactor *= 1.0 - torn;
      // The light is the colour of the lamp at the heart of the split and deeper amber at its lips.
      vec3 glow = mix(uLid * vec3(1.0, 0.45, 0.18), uLid, open * open);
      totalEmissiveRadiance += glow * open * (0.15 + 10.0 * uLeak) + uLid * crack.y * crack.y * uLeak * 0.4;
      // Paper lets a little light through: the shaded side keeps its colour.
      totalEmissiveRadiance += diffuseColor.rgb * (1.0 - metalnessFactor) * 0.1;
    }`,
  })

  const mesh = new Mesh(geometry, material)
  mesh.name = 'pinata-body'
  return mesh
}

/** The jute rope: it starts where it is tied to the star and runs up out of the frame. */
export function createRope(length: number): Mesh {
  const radius = 0.0095
  const geometry = new CylinderGeometry(radius, radius, length, 10, 1, true).translate(0, length / 2, 0)
  const material = new MeshStandardMaterial({ roughness: 1 })
  material.defines = { USE_UV: '' }
  // One turn of the strands every 4 cm.
  const turns = (length / 0.04).toFixed(1)
  patchStandard(material, {
    key: 'pinata-rope',
    uniforms: {},
    vertexPars: 'varying vec3 vLocal;',
    vertexEnd: 'vLocal = position;',
    fragmentPars: `varying vec3 vLocal;\n${noiseGlsl}\n${juteGlsl}`,
    fragment: `diffuseColor.rgb = jute(vec2(vUv.x, vUv.y * ${turns}), vLocal);`,
  })
  const mesh = new Mesh(geometry, material)
  mesh.name = 'pinata-rope'
  return mesh
}

/**
 * The star's shadow on the floor: a soft dark pool, as a thing hanging well
 * above the paper under one big light casts. The scene keeps it under the star.
 */
export function createFloorShadow(opacity: number): Mesh<PlaneGeometry, ShaderMaterial> {
  const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const material = new ShaderMaterial({
    uniforms: { uOpacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = clamp(1.0 - length(vUv - 0.5) * 2.0, 0.0, 1.0);
        gl_FragColor = vec4(0.0, 0.0, 0.0, d * d * (3.0 - 2.0 * d) * uOpacity);
      }`,
    transparent: true,
    depthWrite: false,
  })
  const mesh = new Mesh(geometry, material)
  mesh.renderOrder = -800
  mesh.name = 'pinata-floor-shadow'
  return mesh
}
