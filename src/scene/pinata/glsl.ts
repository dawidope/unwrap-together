import { ShaderChunk, type IUniform, type MeshStandardMaterial } from 'three'

/** Value noise and a height-to-normal helper, shared by the star's materials. */
export const noiseGlsl = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
// Tilts normal n by the slope of height h; p is the view-space position.
vec3 bumpNormal(vec3 n, vec3 p, float h, float strength) {
  vec3 dpdx = dFdx(p);
  vec3 dpdy = dFdy(p);
  vec3 r1 = cross(dpdy, n);
  vec3 r2 = cross(n, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - strength * grad);
}`

/** Three twisted strands of jute. uv.x runs around the rope, uv.y along it in turns. */
export const juteGlsl = /* glsl */ `
vec3 jute(vec2 uv, vec3 p) {
  float strand = sin(fract(uv.x * 3.0 + uv.y) * 3.14159);
  float fibre = vnoise(vec3(uv.x * 40.0, uv.y * 3.0 - uv.x * 9.0, p.x * 7.0));
  vec3 c = mix(vec3(0.042, 0.028, 0.016), vec3(0.61, 0.51, 0.34), 0.25 + 0.75 * strand);
  return c * (0.8 + 0.4 * fibre);
}`

/**
 * Adds code to a MeshStandardMaterial without forking its shader. The pieces
 * land at fixed points of the stock program:
 *  - `normal` replaces the object-space normal (must declare `objectNormal`),
 *  - `position` replaces the object-space position (must declare `transformed`),
 *  - `vertexEnd` runs after the position is known,
 *  - `piece` places the vertex with `uPiece[piece]` (a float expression, the
 *    index of the part of the star it belongs to) in place of the mesh's own
 *    model matrix, so that every part can leave the star as a rigid body,
 *  - `fragment` runs after albedo, roughness, metalness, normal and emissive
 *    are set and before lighting, and may change any of them or discard.
 */
export function patchStandard(
  material: MeshStandardMaterial,
  o: {
    key: string
    uniforms: Record<string, IUniform>
    vertexPars?: string
    normal?: string
    position?: string
    vertexEnd?: string
    piece?: string
    fragmentPars?: string
    fragment?: string
  },
): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, o.uniforms)

    let v = shader.vertexShader.replace('#include <common>', `#include <common>\n${o.vertexPars ?? ''}`)
    if (o.normal) v = v.replace('#include <beginnormal_vertex>', o.normal)
    const begin = o.position ?? '#include <begin_vertex>'
    v = v.replace('#include <begin_vertex>', `${begin}\n${o.vertexEnd ?? ''}`)
    if (o.piece) {
      v = v
        .replace(
          '#include <defaultnormal_vertex>',
          ShaderChunk.defaultnormal_vertex.replace(
            'transformedNormal = normalMatrix * transformedNormal;',
            `transformedNormal = mat3(viewMatrix) * (mat3(uPiece[int(${o.piece} + 0.5)]) * transformedNormal);`,
          ),
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
          vec4 mvPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          mvPosition = viewMatrix * (uPiece[int(${o.piece} + 0.5)] * mvPosition);
          gl_Position = projectionMatrix * mvPosition;`,
        )
    }
    shader.vertexShader = v

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${o.fragmentPars ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.fragment ?? ''}`)
  }
  // One program per kind of patch, however many materials share it.
  material.customProgramCacheKey = () => o.key
}
