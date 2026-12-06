import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three'
import { sceneTheme } from '../theme'

/**
 * The light of the burst: a white-hot core, a soft halo, a ring that runs
 * outward, and beams that turn slowly, as light does when it gets out
 * through the splits of a shell. The same quad, small, is the spark of a blow. A quad that faces the camera, added to the picture as light.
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
      /** The beams: brightness, how fast they die away from the centre (in the quad's own units), and their turn in radians. */
      uRays: { value: 0 },
      uRayFall: { value: 3 },
      /** The beams are only worked out this far from the centre, as a share of the quad's half width. */
      uRayEdge: { value: 1 },
      uSpin: { value: 0 },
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
      uniform float uRays;
      uniform float uRayFall;
      uniform float uRayEdge;
      uniform float uSpin;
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
          + mix(uColor, vec3(1.0), 0.35) * ring * uRingGain;
        if (uRays > 0.0 && d < uRayEdge) {
          // Three sets of thin beams of different widths, turning against one another.
          float a = atan(vAt.y, vAt.x);
          float b1 = 0.5 + 0.5 * sin(a * 6.0 + uSpin);
          float b2 = 0.5 + 0.5 * sin(a * 11.0 - uSpin * 1.6 + 1.7);
          float b3 = 0.5 + 0.5 * sin(a * 19.0 + uSpin * 0.7 + 4.1);
          b1 *= b1 * b1;
          b2 *= b2 * b2;
          b3 *= b3 * b3 * b3;
          float beams = 0.9 * b1 + 0.6 * b2 + 0.4 * b3;
          light += uColor * beams * exp(-d * uRayFall) * smoothstep(0.0, 0.05, d) * smoothstep(uRayEdge, uRayEdge * 0.7, d) * uRays;
        }
        // Where there is next to no light there is nothing to blend.
        if (light.r * fade < 0.003) discard;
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
