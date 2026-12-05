import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector4,
  type IUniform,
} from 'three'
import { TILE_COUNT, TILE_GRID } from '../../../shared/rules'
import { noiseGlsl, patchStandard } from '../pinata/glsl'
import type { Look, PaperFinish } from '../../looks'
import { sceneTheme, studioAlbedo } from '../theme'
import { SEAM_V, tileMatrix } from './layout'

/** Seconds a tile takes to roll up off the box. */
export const CURL_SECONDS = 0.42
/** Seconds from the first lift until the tile is gone. */
export const PEEL_SECONDS = 1.3
/** A start time that never comes: the tile is still on the box. */
const NEVER = 1e9
/** Each tile's square is this much larger than its cell, so that its torn outline fits inside. */
const OVERSIZE = 1.4

const vertexPars = /* glsl */ `
attribute vec4 aPeel; // xy: direction of the stroke on the tile, z: start time, w: seed
attribute vec3 aCell; // column, row, face
uniform float uTime;
varying vec2 vGrid;
varying vec3 vCell;
varying vec3 vPeel;   // x: curl 0..1, y: flight 0..1, z: seed

mat3 turn(vec3 a, float angle) {
  float s = sin(angle), c = cos(angle), k = 1.0 - c;
  return mat3(
    k * a.x * a.x + c,       k * a.x * a.y + s * a.z, k * a.x * a.z - s * a.y,
    k * a.x * a.y - s * a.z, k * a.y * a.y + c,       k * a.y * a.z + s * a.x,
    k * a.x * a.z + s * a.y, k * a.y * a.z - s * a.x, k * a.z * a.z + c);
}

// A tile comes off like paper under a finger: a line sweeps across it in the
// direction of the stroke, and everything behind the line is wound onto a
// roll that travels with it. Then the roll lets go, tumbles and falls.
void peel(vec3 p, out vec3 pos, out vec3 nrm) {
  float t = uTime - aPeel.z;
  float seed = aPeel.w;
  pos = p;
  nrm = vec3(0.0, 0.0, 1.0);
  vPeel = vec3(0.0, 0.0, seed);
  if (t <= 0.0) return;

  vec2 d = aPeel.xy;
  float c = clamp(t / ${CURL_SECONDS.toFixed(3)}, 0.0, 1.0);
  c = 1.0 - (1.0 - c) * (1.0 - c);
  float front = mix(-1.02, 1.05, c);
  float s = dot(p.xy, d);
  float behind = front - s;
  float R = 0.3 + 0.1 * seed;
  if (behind > 0.0) {
    float th = behind / R;
    // The roll winds tighter inside, so its turns do not lie in one another.
    float r = R * max(0.45, 1.0 - 0.08 * th);
    pos = vec3(p.xy + d * (front - r * sin(th) - s), R - r * cos(th));
    nrm = vec3(d * sin(th), cos(th));
  }

  float tf = max(t - ${(CURL_SECONDS * 0.7).toFixed(3)}, 0.0);
  float f = clamp(tf / ${(PEEL_SECONDS - CURL_SECONDS * 0.7).toFixed(3)}, 0.0, 1.0);
  vPeel = vec3(c, f, seed);
  if (tf > 0.0) {
    float seed2 = fract(seed * 7.31 + 0.17);
    float seed3 = fract(seed * 13.7 + 0.61);
    vec3 centre = vec3(d * (front - 0.25), R);
    vec3 axis = normalize(vec3(-d.y, d.x, 0.0) + 0.9 * (vec3(seed2, seed3, seed) - 0.5));
    mat3 spin = turn(axis, tf * (3.0 + 6.0 * seed2) * (seed3 < 0.5 ? -1.0 : 1.0));
    // Thrown off along the stroke and away from the box; the air stops it, then it falls.
    vec3 thrown = vec3(d * (2.4 + 2.0 * seed3) + (vec2(seed2, seed) - 0.5) * 2.0, 3.4 + 2.6 * seed);
    vec3 down = inverse(mat3(modelMatrix * instanceMatrix)) * vec3(0.0, -1.0, 0.0);
    vec3 drift = thrown * (1.0 - exp(-3.2 * tf)) / 3.2 + down * (0.85 * tf * tf);
    float size = 1.0 - smoothstep(0.62, 1.0, f);
    pos = centre + spin * (pos - centre) * size + drift;
    nrm = spin * nrm;
  }
}`

const fragmentPars = /* glsl */ `
${noiseGlsl}
uniform vec3 uBack;
uniform vec4 uTex;   // x: fibre tint, y: kraft flecks, z: laid ribs, w: pale specks
uniform vec3 uSpeck;
uniform vec3 uLight;
uniform float uSeam;
varying vec2 vGrid;
varying vec3 vCell;
varying vec3 vPeel;
`

// Runs before lighting. Tiles are larger than their cells and overlap; a
// wobbly grid decides which tile owns each point, so every tile has a torn
// outline that fits its neighbours exactly.
const fragment = /* glsl */ `
{
  if (vGrid.x < 0.0 || vGrid.y < 0.0 || vGrid.x > ${TILE_GRID}.0 || vGrid.y > ${TILE_GRID}.0) discard;
  float face = floor(vCell.z + 0.5);
  vec2 wobble = vec2(
    vnoise(vec3(vGrid * 2.3, face * 7.1)),
    vnoise(vec3(vGrid * 2.3 + 17.0, face * 7.1 + 3.0))) - 0.5;
  vec2 fray = vec2(
    vnoise(vec3(vGrid * 11.0, face * 5.3 + 1.0)),
    vnoise(vec3(vGrid * 11.0 + 9.0, face * 5.3 + 4.0))) - 0.5;
  vec2 torn = vGrid + 0.27 * wobble + 0.08 * fray;
  vec2 owner = clamp(floor(torn), 0.0, ${TILE_GRID - 1}.0);
  if (abs(owner.x - vCell.x) > 0.5 || abs(owner.y - vCell.y) > 0.5) discard;

  // The last of the flight: the scrap thins out to nothing.
  float gone = smoothstep(0.7, 1.0, vPeel.y);
  if (gone > 0.0 && hash13(vec3(gl_FragCoord.xy, vPeel.z * 91.0)) < gone) discard;

  vec2 q = vGrid + face * 13.0;
  #ifndef PAPER_LOW
    // Paper fibres: long along the sheet, with a finer grain across.
    float fibre = 0.6 * vnoise(vec3(q.x * 46.0, q.y * 7.0, 1.0)) + 0.4 * vnoise(vec3(q * 30.0, 5.0));
    normal = bumpNormal(normal, -vViewPosition, fibre, 0.0009);
    roughnessFactor = clamp(roughnessFactor + 0.12 * (fibre - 0.5), 0.0, 1.0);
    diffuseColor.rgb *= 1.0 + uTex.x * (fibre - 0.5);
  #endif

  // What makes each sheet its own. The low tier keeps the part that reads from across the room.
  if (uTex.y > 0.0) {
    // Kraft: cloudy pulp, with short dark fibres and pale ones caught in it.
    float pulp = 0.2 * (vnoise(vec3(q * 2.6, 7.0)) - 0.5);
    #ifndef PAPER_LOW
      float dark = smoothstep(0.7, 0.84, max(vnoise(vec3(q.x * 150.0, q.y * 34.0, 9.0)), vnoise(vec3(q.x * 36.0 + 3.0, q.y * 140.0, 4.0))));
      float pale = smoothstep(0.76, 0.9, vnoise(vec3(q * 105.0, 2.0)));
      pulp += 0.22 * pale - 0.34 * dark;
    #endif
    diffuseColor.rgb *= 1.0 + uTex.y * pulp;
  }
  if (uTex.z > 0.0) {
    // Laid paper: fine ribs left by the mould, which catch the key light. They fade out before they are too fine to draw.
    #ifdef PAPER_LOW
      // Wider ribs, which a phone can draw without help: one sine and nothing else.
      diffuseColor.rgb *= 1.0 + 0.045 * uTex.z * sin(q.y * 40.0);
    #else
      float phase = q.y * 64.0;
      float rib = sin(phase) * uTex.z * (1.0 - smoothstep(0.6, 1.6, fwidth(phase)));
      normal = bumpNormal(normal, -vViewPosition, rib, 0.00016);
      diffuseColor.rgb *= 1.0 + 0.05 * rib;
    #endif
  }
  if (uTex.w > 0.0) {
    #ifdef PAPER_LOW
      // The cheap dusting: one hash for each cell of a coarser grid says whether it has a fleck, where and how big. Hard-edged.
      vec2 g = q * 4.0;
      float h = hash13(vec3(floor(g), 3.0));
      vec2 away = fract(g) - 0.5 - 0.5 * (fract(h * vec2(17.0, 41.0)) - 0.5);
      float r = 0.07 + 0.08 * h;
      if (h > 0.7 && dot(away, away) < r * r) diffuseColor.rgb = mix(diffuseColor.rgb, uSpeck, uTex.w);
    #else
    // A dusting of pale flecks, each in a cell of its own: some are missing, no two are alike.
    vec2 g = q * 5.0;
    vec3 id = vec3(floor(g), 3.0);
    float h = hash13(id);
    vec2 at = 0.5 + 0.56 * (vec2(hash13(id + 11.0), hash13(id + 23.0)) - 0.5);
    float r = 0.04 + 0.1 * h * h;
    float d = length(fract(g) - at);
    // The width of a pixel, from the sheet itself: d jumps from one cell to the next.
    float px = 0.7 * length(fwidth(g));
    float speck = uTex.w * step(0.7, h) * (1.0 - smoothstep(r - px, r + px, d));
    diffuseColor.rgb = mix(diffuseColor.rgb, uSpeck, speck);
    roughnessFactor = mix(roughnessFactor, 0.45, speck);
    #endif
  }

  if (!gl_FrontFacing) {
    // The unprinted side.
    diffuseColor.rgb = uBack;
  } else if (face < 3.5) {
    // Light from the gap under the lid, coming through the paper.
    float y = (vGrid.y - ${(SEAM_V * TILE_GRID).toFixed(4)}) / 0.3;
    totalEmissiveRadiance += uLight * (uSeam * exp(-y * y) * (1.0 - vPeel.x));
  }

  // A torn edge shows the white core of the paper.
  vec2 inCell = torn - owner;
  float edge = min(min(inCell.x, 1.0 - inCell.x), min(inCell.y, 1.0 - inCell.y));
  float core = (1.0 - smoothstep(0.0, 0.045, edge)) * step(0.001, vPeel.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.88, 0.84), 0.75 * core);
}`

export type Paper = {
  mesh: InstancedMesh
  uniforms: { uTime: IUniform<number>; uSeam: IUniform<number> }
  /** Number of tiles that have been taken off. */
  readonly peeled: number
  isPeeled(id: number): boolean
  /**
   * Starts a tile coming off at time `at` (on the `uTime` clock), rolling in
   * the direction (dx, dy) of the face's u and v. False if it was already off.
   */
  peel(id: number, dx: number, dy: number, at: number): boolean
  /** Takes a tile off without showing it: it was peeled before this screen joined. */
  strip(id: number): void
  dispose(): void
}

/** The wrapping paper: TILE_COUNT tiles in one draw call. */
/** What each kind of sheet is like: its roughness and the `uTex` strengths of the shader. */
const FINISH: Record<PaperFinish, { roughness: number; tex: [number, number, number, number] }> = {
  smooth: { roughness: 0.86, tex: [0.05, 0, 0, 0] },
  kraft: { roughness: 0.93, tex: [0.12, 1, 0, 0] },
  laid: { roughness: 0.8, tex: [0.07, 0, 1, 0] },
  snow: { roughness: 0.78, tex: [0.06, 0, 0, 0.9] },
}

/**
 * Light off the paper (see `studioAlbedo`). Measured in the lab: the faces
 * the key falls on send back 1.56 of a white sheet's albedo and the face in
 * shade 0.5, each with about 0.03 of gloss on top (0.02 is taken off, which keeps the hue of the darkest papers). At these values the lit
 * faces show a shade lighter than the swatch and the shaded face a shade darker.
 */
const PAPER = { exposure: 1.2, gloss: 0.02 }

export function createPaper(o: { look: Pick<Look, 'paper' | 'paperFinish' | 'ribbon'>; low: boolean }): Paper {
  const finish = FINISH[o.look.paperFinish]
  const segments = o.low ? 4 : 6
  const geometry = new PlaneGeometry(OVERSIZE, OVERSIZE, segments, segments)

  const peel = new Float32Array(TILE_COUNT * 4)
  const cell = new Float32Array(TILE_COUNT * 3)
  const off = new Uint8Array(TILE_COUNT)
  for (let id = 0; id < TILE_COUNT; id++) {
    peel.set([1, 0, NEVER, hash(id)], id * 4)
    cell.set([id % TILE_GRID, Math.floor(id / TILE_GRID) % TILE_GRID, Math.floor(id / (TILE_GRID * TILE_GRID))], id * 3)
  }
  const aPeel = new InstancedBufferAttribute(peel, 4)
  geometry.setAttribute('aPeel', aPeel)
  geometry.setAttribute('aCell', new InstancedBufferAttribute(cell, 3))

  const front = studioAlbedo(o.look.paper, PAPER.exposure, PAPER.gloss)
  // Light papers are a shade greyer inside, dark papers are plain white inside.
  const luma = front.r * 0.3 + front.g * 0.6 + front.b * 0.1
  const light = luma > 0.2
  const back = light ? front.clone().multiply(new Color('#CFC4AE')) : new Color('#E4DED2')

  const uniforms = {
    uTime: { value: 0 },
    uSeam: { value: 0 },
    uBack: { value: back },
    uTex: { value: new Vector4(...finish.tex) },
    uSpeck: { value: studioAlbedo(o.look.ribbon, PAPER.exposure, PAPER.gloss) },
    // Less light gets through a dark paper.
    uLight: { value: new Color(sceneTheme.lidLight).multiplyScalar(0.3 + 0.7 * Math.min(1, luma * 1.3)) },
  }
  const material = new MeshStandardMaterial({ color: front, roughness: finish.roughness, side: DoubleSide })
  if (o.low) material.defines = { ...material.defines, PAPER_LOW: '' }
  patchStandard(material, {
    key: o.low ? 'box-paper-low' : 'box-paper',
    uniforms,
    vertexPars,
    normal: 'vec3 peeled; vec3 objectNormal; peel(position, peeled, objectNormal);',
    position: 'vec3 transformed = peeled;',
    vertexEnd: 'vGrid = aCell.xy + 0.5 + position.xy; vCell = aCell;',
    fragmentPars,
    fragment,
  })

  const mesh = new InstancedMesh(geometry, material, TILE_COUNT)
  const matrix = new Matrix4()
  for (let id = 0; id < TILE_COUNT; id++) mesh.setMatrixAt(id, tileMatrix(id, matrix))
  mesh.instanceMatrix.needsUpdate = true
  // Tiles fly well outside the box.
  mesh.frustumCulled = false

  let peeled = 0
  const take = (id: number, dx: number, dy: number, at: number) => {
    if (id < 0 || id >= TILE_COUNT || off[id]) return false
    off[id] = 1
    peeled++
    const length = Math.hypot(dx, dy)
    peel[id * 4] = length > 1e-6 ? dx / length : 0.6
    peel[id * 4 + 1] = length > 1e-6 ? dy / length : 0.8
    peel[id * 4 + 2] = at
    aPeel.needsUpdate = true
    return true
  }

  return {
    mesh,
    uniforms,
    get peeled() {
      return peeled
    },
    isPeeled: (id) => off[id] === 1,
    peel: take,
    strip: (id) => void take(id, 1, 0, -100),
    dispose() {
      geometry.dispose()
      material.dispose()
      mesh.dispose()
    },
  }
}

/** A fixed number in 0..1 for each tile. */
function hash(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}
