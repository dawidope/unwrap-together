import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, type RefObject } from 'react'
import { Color, ShaderMaterial, Vector2, Vector3 } from 'three'
import { NO_SHADOW_LAYER } from './GroundShadow'
import { sceneTheme, type Backdrop, type SetId } from './theme'

/** CSS custom property that follows the colour at the canvas border. */
export const EDGE_VAR = '--stage-edge'

type Rgb = [number, number, number]

const hexToRgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerpRgb = (a: string, b: string, t: number, out: Vector3) => {
  const p = hexToRgb(a)
  const q = hexToRgb(b)
  return out.set(lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t))
}
const css = (v: Vector3) =>
  `rgb(${Math.round(v.x * 255)}, ${Math.round(v.y * 255)}, ${Math.round(v.z * 255)})`

const scratch = new Vector3()

/** One triangle that covers the whole viewport. */
const TRIANGLE = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0])

/** The colour of the canvas border, and so of the page, for a set and a dim level. */
export function edgeColor(set: SetId, dim: number): string {
  const { lit, dimmed } = sceneTheme[set]
  return css(lerpRgb(lit.edge, dimmed.edge, dim, scratch))
}

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`

// Colours arrive sRGB-encoded and are mixed that way, as a CSS gradient would
// be, then decoded once. The frame buffer is linear; the last post effect
// leaves the backdrop out of tone mapping, so these colours reach the screen
// exactly as written.
const fragmentShader = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uMid;
uniform vec3 uEdge;
uniform float uMidAt;
uniform vec2 uCentre;
uniform vec2 uRadius;
uniform float uFeather;
uniform vec2 uSize;
varying vec2 vUv;

vec3 decode(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);

  // The pool of light.
  float d = smoothstep(0.0, 1.0, clamp(length((p - uCentre) / uRadius), 0.0, 1.0));
  vec3 pool = d < uMidAt
    ? mix(uCore, uMid, d / uMidAt)
    : mix(uMid, uEdge, (d - uMidAt) / (1.0 - uMidAt));

  // Settle into the page colour along the border of the canvas, with round corners.
  vec2 border = min(p, 1.0 - p) * uSize / min(uSize.x, uSize.y);
  float inside = 1.0 - length(clamp(1.0 - border / uFeather, 0.0, 1.0));
  vec3 c = mix(uEdge, pool, smoothstep(0.0, 1.0, inside));

  gl_FragColor = vec4(decode(c), 1.0);
}`

/**
 * The seamless paper backdrop. It has no horizon because it has no geometry
 * in the world: the pool of light is drawn in screen space behind everything,
 * so the composition holds at any aspect ratio and the border of the canvas
 * always lands on the page colour.
 *
 * It also owns that contract: it sets the clear colour and publishes the
 * border colour as the CSS custom property `--stage-edge`.
 */
export function Cyclorama({ set, dim }: { set: SetId; dim: RefObject<number> }) {
  const gl = useThree((s) => s.gl)

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uCore: { value: new Vector3() },
          uMid: { value: new Vector3() },
          uEdge: { value: new Vector3() },
          uMidAt: { value: 0.5 },
          uCentre: { value: new Vector2() },
          uRadius: { value: new Vector2(1, 1) },
          uFeather: { value: sceneTheme.feather },
          uSize: { value: new Vector2(1, 1) },
        },
      }),
    [],
  )
  useLayoutEffect(() => () => material.dispose(), [material])

  const state = useMemo(() => ({ css: '', clear: new Color() }), [])
  useLayoutEffect(
    () => () => {
      document.documentElement.style.removeProperty(EDGE_VAR)
    },
    [],
  )

  useFrame(({ size }) => {
    const t = dim.current
    const a: Backdrop = sceneTheme[set].lit
    const b: Backdrop = sceneTheme[set].dimmed
    const u = material.uniforms

    lerpRgb(a.core, b.core, t, u.uCore.value)
    lerpRgb(a.mid, b.mid, t, u.uMid.value)
    // Snap the border colour to 8 bits so the canvas and the CSS agree exactly.
    lerpRgb(a.edge, b.edge, t, u.uEdge.value).multiplyScalar(255).round().divideScalar(255)
    u.uMidAt.value = lerp(a.midAt, b.midAt, t)
    u.uCentre.value.set(lerp(a.centre[0], b.centre[0], t), lerp(a.centre[1], b.centre[1], t))
    u.uSize.value.set(size.width, size.height)

    // The radii are fractions of width and height, tuned for a phone. On a
    // wide screen the pool would stretch into a flat band, so cap its width.
    const ry = lerp(a.radius[1], b.radius[1], t) * size.height
    const rx = Math.min(lerp(a.radius[0], b.radius[0], t) * size.width, ry * 1.9)
    u.uRadius.value.set(rx / size.width, ry / size.height)

    const edge = css(u.uEdge.value)
    if (edge !== state.css) {
      state.css = edge
      gl.setClearColor(state.clear.setStyle(edge), 1)
      document.documentElement.style.setProperty(EDGE_VAR, edge)
    }
  })

  return (
    <mesh frustumCulled={false} renderOrder={-1000} layers={NO_SHADOW_LAYER} material={material}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[TRIANGLE, 3]} />
      </bufferGeometry>
    </mesh>
  )
}
