import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
} from 'three'
import { mulberry32 } from '../../../shared/rng'
import { crackGlsl } from './cracks'
import type { Tier } from '../quality'
import { patchStandard } from './glsl'
import type { Look } from '../../looks'
import { studioAlbedo } from '../theme'
import { BALL, BASE_D, CONE_DIRS, CONE_R, CORE_R, CREPE, PIECES, POINTS, TIP_D, type StarUniforms } from './star'

/** The colours of the rows of fringe on the ball. */
/** Light off the lit side of the ball's fringe, for white crepe (see `studioAlbedo`). */
const CORE_EXPOSURE = 1.4

/** The ball's bands of crepe, from the top: two of the look's core colour, then one of its trim. */
export const coreBands = (look: Pick<Look, 'core' | 'trim'>): readonly string[] => [look.core, look.core, look.trim]
/** The streamers at the tip of each cone. */
const TASSEL = ['#E9A21E', '#EFEAE0', '#C92C6D', '#17928F', '#F6E2A8']
export const STREAMERS_PER_TIP = 11

/**
 * Crepe paper, lit as paper: fine crinkles across `vCrinkle.x`, a shadow under
 * the row above (`vUv.y` = 0 at the glued edge) and, on the fringe, the cuts
 * that make it a fringe and the tear of a crack.
 */
const crepeFragment = /* glsl */ `{
  float seed = vCrinkle.z;
  float wave = sin(vCrinkle.x + seed * 50.0 + sin(vCrinkle.y + seed * 20.0) * 1.3);
  #ifdef LOW_TIER
    float fine = 0.0;
  #else
    float fine = sin(vCrinkle.x * 3.3 + wave * 1.5);
  #endif
  normal = normalize(normal + normalize(vCrinkleDir) * (wave * 0.24 + fine * 0.1));
  diffuseColor.rgb *= 0.93 + 0.07 * wave;

  #ifdef FRINGE
    vec2 crack = crackSample(vLocal);
    float edge = crackEdge();
    if (crack.x > edge) discard;

    // Cut into teeth from a third of the way down.
    float cut = smoothstep(0.24, 0.36, vUv.y);
    float across = abs(fract(vUv.x * TEETH + seed) - 0.5) * 2.0;
    float gap = cut * (0.1 + 0.16 * vUv.y);
    if (across > 1.0 - gap) discard;

    float under = mix(0.34, 1.0, smoothstep(0.0, 0.75, vUv.y));
    float side = 1.0 - 0.4 * cut * smoothstep(0.35, 1.0, across / (1.0 - gap));
    diffuseColor.rgb *= under * side;

    // Scorched edge of the tear, and the light inside falling on the paper around it.
    float torn = smoothstep(edge - 0.2, edge, crack.x);
    diffuseColor.rgb *= 1.0 - 0.85 * torn;
    totalEmissiveRadiance += uLid * crack.y * crack.y * uLeak * 3.2;
  #else
    diffuseColor.rgb *= mix(0.7, 1.0, smoothstep(0.0, 0.3, vUv.y));
  #endif
  // Paper lets a little light through: the shaded side keeps its colour.
  totalEmissiveRadiance += diffuseColor.rgb * 0.1;
}`

const crepeVaryings = /* glsl */ `
  #ifdef LOW_TIER
    #define TEETH 4.0
  #else
    #define TEETH 3.0
  #endif
  varying vec3 vCrinkle;
  varying vec3 vCrinkleDir;
  varying vec3 vLocal;`

const scratch = {
  x: new Vector3(),
  y: new Vector3(),
  z: new Vector3(),
  p: new Vector3(),
  n: new Vector3(),
  m: new Matrix4(),
  c: new Color(),
}
const DOWN = new Vector3(0, -1, 0)
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * The fringe: small strips of crepe, glued by one edge in rows around the
 * ball and around each cone, each curling away from the surface. One
 * instanced mesh; the strips bend in the vertex shader.
 *
 * The strips are the star's fill-rate cost: alpha-tested, two-sided and
 * about three deep. The low tier glues on fewer rows of wider strips (about
 * half as many strips, a quarter fewer layers) and skips the fine crinkle.
 */
export function createFringe(u: StarUniforms, tier: Tier, look: Pick<Look, 'core' | 'trim'>): InstancedMesh {
  // The film curve lifts a lit cinnabar towards orange: the crepe of the ball is dyed the colour that shows as the swatch.
  const bands = coreBands(look).map((hex) => studioAlbedo(hex, CORE_EXPOSURE))
  const low = tier === 'low'
  const rnd = mulberry32(0x5eed)
  const matrices: number[] = []
  const colors: number[] = []
  const bends: number[] = []
  const pieces: number[] = []
  const { x, y, z, p, n, m, c } = scratch

  /**
   * One strip glued at `p` on a surface with normal `n`, hanging along `hang`
   * with its width along `across`.
   */
  const add = (hang: Vector3, across: Vector3, width: number, length: number, color: string | Color, piece: number) => {
    pieces.push(piece)
    y.copy(hang).normalize()
    x.copy(across).addScaledVector(y, -across.dot(y)).normalize()
    z.crossVectors(x, y)
    if (z.dot(n) < 0) {
      x.negate()
      z.negate()
    }
    // Handmade: nothing is quite straight.
    x.applyAxisAngle(z, (rnd() - 0.5) * 0.3)
    y.applyAxisAngle(z, (rnd() - 0.5) * 0.3)
    const l = length * (0.82 + rnd() * 0.36)
    m.makeBasis(x.multiplyScalar(width), y.multiplyScalar(l), z.multiplyScalar(l))
    m.setPosition(p.addScaledVector(n, 0.004))
    matrices.push(...m.elements)

    c.set(color).multiplyScalar(0.82 + rnd() * 0.36)
    colors.push(c.r, c.g, c.b)
    // Curl away from the surface, how much the wind moves it, and a random seed.
    bends.push(0.2 + rnd() * 0.55, 0.5 + rnd(), rnd())
  }

  // The ball: rings of latitude, each hanging over the one below.
  const hang = new Vector3()
  const across = new Vector3()
  const south = new Vector3()
  const coneLength = TIP_D - BASE_D
  const width = low ? 0.074 : 0.054
  const rowStep = low ? 0.152 : 0.118
  for (let row = 0, theta = 0.07; theta < Math.PI - 0.1; row++, theta += rowStep) {
    const count = Math.max(6, Math.round((Math.PI * 2 * CORE_R * Math.sin(theta)) / (width * 0.78)))
    const color = bands[Math.floor(row / 2) % bands.length]
    for (let i = 0; i < count; i++) {
      const phi = ((i + (row % 2) * 0.5 + (rnd() - 0.5) * 0.3) / count) * Math.PI * 2
      n.set(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi))

      // Not where a cone is glued on.
      const covered = CONE_DIRS.some((dir) => {
        const along = n.dot(dir) * CORE_R
        const off = Math.sqrt(Math.max(0, CORE_R * CORE_R - along * along))
        return along > 0 && off < CONE_R * (1 - (along - BASE_D) / coneLength) - 0.012
      })
      if (covered) continue

      p.copy(n).multiplyScalar(CORE_R)
      south.set(Math.cos(theta) * Math.cos(phi), -Math.sin(theta), Math.cos(theta) * Math.sin(phi))
      across.set(-Math.sin(phi), 0, Math.cos(phi))
      // Under the ball the fringe hangs free instead of hugging it.
      hang.copy(south).lerp(DOWN, smooth(0.1, -0.7, n.y) * 0.6).addScaledVector(n, 0.22)
      add(hang, across, width, 0.086, color, BALL)
    }
  }

  // The cones: rings from the base to the foil, fringe pointing back at the ball.
  const a = new Vector3(0, 0, 1)
  const b = new Vector3()
  const out = new Vector3()
  CONE_DIRS.forEach((dir, k) => {
    b.crossVectors(dir, a)
    const rows = low ? 10 : 13
    for (let row = 0; row < rows; row++) {
      const t = 0.045 + (row * 0.672) / (rows - 1)
      const r = CONE_R * (1 - t)
      const shrink = 0.62 + 0.38 * (1 - t)
      const w = (low ? 0.06 : 0.044) * shrink
      const count = Math.max(5, Math.round((Math.PI * 2 * r) / (w * 0.74)))
      for (let i = 0; i < count; i++) {
        const psi = ((i + (row % 2) * 0.5 + (rnd() - 0.5) * 0.3) / count) * Math.PI * 2
        out.copy(a).multiplyScalar(Math.cos(psi)).addScaledVector(b, Math.sin(psi))
        p.copy(dir).multiplyScalar(BASE_D + t * coneLength).addScaledVector(out, r)
        if (p.length() < CORE_R + 0.012) continue

        n.copy(out).multiplyScalar(coneLength).addScaledVector(dir, CONE_R).normalize()
        hang.copy(dir).multiplyScalar(-coneLength).addScaledVector(out, CONE_R).normalize()
        hang.addScaledVector(n, 0.32).addScaledVector(DOWN, 0.25)
        across.crossVectors(dir, out)
        add(hang, across, w, 0.072 * shrink, CREPE[k], k)
      }
    }
  })

  // The cones' strips go first and the ball's last, so that once the ball is gone its strips are simply not drawn.
  const ballStrips = pieces.filter((piece) => piece === BALL).length
  const coneFirst = (list: number[], size: number) => list.push(...list.splice(0, ballStrips * size))
  coneFirst(matrices, 16)
  coneFirst(colors, 3)
  coneFirst(bends, 3)
  coneFirst(pieces, 1)

  // x across (-0.5..0.5), y from the glued edge (0) to the free end (1).
  const geometry = new PlaneGeometry(1, 1, 2, 4).translate(0, 0.5, 0)
  geometry.setAttribute('aBend', new InstancedBufferAttribute(new Float32Array(bends), 3))
  geometry.setAttribute('aPiece', new InstancedBufferAttribute(new Float32Array(pieces), 1))

  const material = new MeshStandardMaterial({ roughness: 0.86, side: DoubleSide })
  material.defines = low ? { USE_UV: '', FRINGE: '', LOW_TIER: '' } : { USE_UV: '', FRINGE: '' }
  patchStandard(material, {
    key: `pinata-fringe-${tier}`,
    uniforms: u,
    vertexPars: /* glsl */ `
      attribute vec3 aBend;
      attribute float aPiece;
      uniform mat4 uPiece[${PIECES}];
      uniform float uTime;
      uniform float uWind;
      uniform float uFlutter;
      uniform vec3 uInertia;
      ${crepeVaryings}`,
    // The strip is rolled into an arc of total angle "curl": the wind, the air
    // the star moves through and the shiver after a hit all change that angle.
    normal: /* glsl */ `
      vec3 facing = normalize(mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0));
      float curl = aBend.x
        + uWind * aBend.y * 0.3 * sin(uTime * (2.1 + aBend.z * 1.9) + aBend.z * 40.0)
        + uFlutter * aBend.y * 0.55 * sin(uTime * 34.0 + aBend.z * 90.0)
        + dot(facing, uInertia);
      curl = clamp(curl, -0.5, 2.2);
      curl = abs(curl) < 0.02 ? 0.02 : curl;
      float turn = curl * position.y;
      // Cupped a little across its width, as paper off a roll is.
      float cup = (0.25 - position.x * position.x) * 0.5;
      vec3 objectNormal = normalize(vec3(position.x * 0.5, -sin(turn), cos(turn)));`,
    position: /* glsl */ `
      vec3 transformed = vec3(position.x, sin(turn) / curl, (1.0 - cos(turn)) / curl + cup * position.y);`,
    vertexEnd: /* glsl */ `
      vLocal = (instanceMatrix * vec4(transformed, 1.0)).xyz;
      vCrinkle = vec3(uv.x * 44.0, uv.y * 7.0, aBend.z);
      vCrinkleDir = mat3(viewMatrix) * (mat3(uPiece[int(aPiece + 0.5)]) * (mat3(instanceMatrix) * vec3(1.0, 0.0, 0.0)));`,
    piece: 'aPiece',
    fragmentPars: `${crepeVaryings}\n${crackGlsl}`,
    fragment: crepeFragment,
  })

  const count = bends.length / 3
  const mesh = new InstancedMesh(geometry, material, count)
  mesh.instanceMatrix.array.set(matrices)
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(colors), 3)
  // The strips bend outside the box of the flat strip; the star is always in view anyway.
  mesh.frustumCulled = false
  mesh.name = 'pinata-fringe'
  /** How many strips are on the cones: set `mesh.count` to this to leave the ball's out. */
  mesh.userData.coneStrips = count - ballStrips
  return mesh
}

/**
 * The tassels: long streamers of crepe at the tip of every cone. They are not
 * rigid parts of the star. Each tip has a direction it hangs in (`uHang`,
 * simulated on the CPU), and the strips are laid out in world space along it,
 * so they trail behind the star and swing after it stops, and go with their
 * cone when it comes off. The mesh must sit at the root of the scene,
 * untransformed.
 */
export function createTassels(u: StarUniforms): InstancedMesh {
  const rnd = mulberry32(0x7a55e1)
  const count = POINTS * STREAMERS_PER_TIP
  const anchors = new Float32Array(count * 4)
  const spreads = new Float32Array(count * 3)
  const shapes = new Float32Array(count * 4)
  const colors = new Float32Array(count * 3)
  const c = scratch.c
  const s = scratch.p

  for (let i = 0; i < count; i++) {
    const tip = Math.floor(i / STREAMERS_PER_TIP)
    const dir = CONE_DIRS[tip]
    anchors.set([dir.x * (TIP_D - 0.006), dir.y * (TIP_D - 0.006), 0, tip], i * 4)

    // Each streamer leaves the tip its own way: on along the cone, and fanned out.
    const fan = rnd() * Math.PI * 2
    s.set(Math.cos(fan), (rnd() - 0.5) * 0.5, Math.sin(fan)).multiplyScalar(0.35 + rnd() * 0.45)
    s.addScaledVector(dir, 0.8)
    spreads.set([s.x, s.y, s.z], i * 3)

    // Length, width, a random phase, and how many radians it twists along its length.
    shapes.set([0.2 + rnd() * 0.17, 0.016 + rnd() * 0.01, rnd(), (rnd() - 0.5) * 9], i * 4)

    c.set(TASSEL[i % TASSEL.length]).multiplyScalar(0.85 + rnd() * 0.3)
    colors.set([c.r, c.g, c.b], i * 3)
  }

  const geometry = new PlaneGeometry(1, 1, 1, 10).translate(0, 0.5, 0)
  geometry.setAttribute('aAnchor', new InstancedBufferAttribute(anchors, 4))
  geometry.setAttribute('aSpread', new InstancedBufferAttribute(spreads, 3))
  geometry.setAttribute('aShape', new InstancedBufferAttribute(shapes, 4))

  const material = new MeshStandardMaterial({ roughness: 0.84, side: DoubleSide })
  material.defines = { USE_UV: '' }
  patchStandard(material, {
    key: 'pinata-tassels',
    uniforms: u,
    vertexPars: /* glsl */ `
      attribute vec4 aAnchor;
      attribute vec3 aSpread;
      attribute vec4 aShape;
      uniform float uTime;
      uniform float uWind;
      uniform mat4 uPiece[${PIECES}];
      uniform vec3 uHang[${POINTS}];
      ${crepeVaryings}`,
    // The streamer leaves the tip along its spread, then gravity takes it:
    // centre(t) = anchor + length * (spread * (t - t*t/2) / 2 + hang * t*t).
    normal: /* glsl */ `
      float t = position.y;
      int tip = int(aAnchor.w + 0.5);
      vec3 hang = uHang[tip];
      vec3 anchor = (uPiece[tip] * vec4(aAnchor.xyz, 1.0)).xyz;
      vec3 spread = mat3(uPiece[tip]) * aSpread;
      float phase = aShape.z * 6.2832;
      vec3 centre = anchor + aShape.x * (spread * (t - 0.5 * t * t) * 0.5 + hang * t * t);
      vec3 along = normalize(spread * (1.0 - t) * 0.5 + hang * 2.0 * t + vec3(0.0, -0.02, 0.0));

      // A slow flap of the loose end in the wind.
      vec3 toEye = normalize(cameraPosition - centre);
      vec3 sideways = normalize(cross(along, toEye));
      centre += sideways * sin(uTime * (1.6 + aShape.z) + phase + t * 5.0) * 0.012 * t * (0.4 + uWind);

      // A ribbon, twisting along its length.
      float twist = phase + aShape.w * t + 0.5 * sin(uTime * 1.3 + phase) * t;
      vec3 blade = sideways * cos(twist) + cross(along, sideways) * sin(twist);
      vec3 objectNormal = normalize(cross(blade, along));`,
    position: /* glsl */ `
      vec3 transformed = centre + blade * position.x * aShape.y * (1.0 - 0.35 * t);`,
    vertexEnd: /* glsl */ `
      vLocal = transformed;
      vCrinkle = vec3(uv.y * aShape.x * 900.0, uv.x * 5.0, aShape.z);
      vCrinkleDir = mat3(viewMatrix) * along;`,
    fragmentPars: crepeVaryings,
    fragment: crepeFragment,
  })

  const mesh = new InstancedMesh(geometry, material, count)
  // Instance matrices stay identity: the shader places every strip itself.
  mesh.instanceColor = new InstancedBufferAttribute(colors, 3)
  mesh.frustumCulled = false
  mesh.name = 'pinata-tassels'
  return mesh
}
