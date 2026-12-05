import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three'
import { sceneTheme } from '../theme'

/**
 * The light of the burst: a white-hot core, a soft halo and a thin ring that
 * runs outward. A quad that faces the camera, added to the picture as light.
 * `uSize` is its width in world units; the scene keeps it no larger than the
 * light that is left.
 */
export function createFlash(): Mesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    uniforms: {
      uSize: { value: 0.001 },
      uCore: { value: 0 },
      /** Falloff of the core, in the quad's own units: the core keeps its size as the quad shrinks. */
      uCoreTight: { value: 90 },
      uHalo: { value: 0 },
      /** Radius of the ring as a share of the quad's half width, how thin it is, and its brightness. */
      uRing: { value: 0 },
      uRingThin: { value: 60 },
      uRingGain: { value: 0 },
      uColor: { value: new Color(sceneTheme.lidLight) },
    },
    vertexShader: /* glsl */ `
      uniform float uSize;
      varying vec2 vAt;
      void main() {
        vAt = position.xy * 2.0;
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mv.xy += position.xy * uSize;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uCore;
      uniform float uCoreTight;
      uniform float uHalo;
      uniform float uRing;
      uniform float uRingThin;
      uniform float uRingGain;
      uniform vec3 uColor;
      varying vec2 vAt;
      void main() {
        float d = length(vAt);
        // Nothing to add outside the disc.
        if (d > 1.0) discard;
        float fade = smoothstep(1.0, 0.7, d);
        float core = exp(-d * d * uCoreTight);
        float h = 1.0 - d;
        float halo = h * h * h;
        float r = (d - uRing) * uRingThin;
        float ring = exp(-r * r);
        vec3 light = mix(uColor, vec3(1.0), 0.6) * core * uCore
          + uColor * halo * uHalo
          + uColor * vec3(1.0, 0.8, 0.55) * ring * uRingGain;
        gl_FragColor = vec4(light * fade, 1.0);
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  })
  const mesh = new Mesh(new PlaneGeometry(1, 1), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 900
  mesh.name = 'burst-flash'
  return mesh
}
