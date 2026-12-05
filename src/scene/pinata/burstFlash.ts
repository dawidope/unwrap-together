import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three'
import { sceneTheme } from '../theme'

/**
 * The light of the burst: a white-hot core, a soft halo and a thin ring that
 * runs outward. A quad that faces the camera, added to the picture as light.
 */
export function createFlash(): Mesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    uniforms: {
      uSize: { value: 0.001 },
      uCore: { value: 0 },
      uHalo: { value: 0 },
      /** Radius of the ring as a share of the quad's half width, and its brightness. */
      uRing: { value: 0 },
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
      uniform float uHalo;
      uniform float uRing;
      uniform float uRingGain;
      uniform vec3 uColor;
      varying vec2 vAt;
      void main() {
        float d = length(vAt);
        float fade = smoothstep(1.0, 0.7, d);
        float core = exp(-d * d * 90.0);
        float halo = pow(max(0.0, 1.0 - d), 3.0);
        float ring = exp(-pow((d - uRing) * 60.0, 2.0));
        // Thin rays, as a lens would draw them.
        float a = atan(vAt.y, vAt.x);
        float rays = pow(abs(sin(a * 3.0 + 0.4)), 300.0) * exp(-d * 7.0);
        vec3 light = mix(uColor, vec3(1.0), 0.6) * core * uCore
          + uColor * (halo * uHalo + rays * uCore * 0.12)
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
