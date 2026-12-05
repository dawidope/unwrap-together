import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, type JSX, type RefObject } from 'react'
import { BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector2, Vector3 } from 'three'
import { NO_SHADOW_LAYER } from '../GroundShadow'
import { timeScale } from '../slowmo'
import { sceneTheme } from '../theme'
import { seeded } from './geometry'

/** The air the snow falls through: centred here, this wide, tall and deep. It reaches from the floor up. */
const CENTRE = new Vector3(0, 2.4, 0.3)
const VOLUME = new Vector3(7.2, 4.8, 6)

const vertex = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform vec3 uCentre;
uniform vec3 uVolume;
uniform vec3 uBeamFrom;
uniform vec3 uBeamDir;
uniform float uKey;
uniform float uFocus;
uniform float uHeight;
uniform vec2 uBand;
uniform float uDefocus;
uniform float uMaxSize;
varying float vLight;
varying float vSoft;

void main() {
  float r = aSeed;
  vec3 p = position;
  // Each flake falls at its own pace and comes round again at the top.
  p.y = fract(p.y - uTime * (0.15 + 0.13 * r) / uVolume.y);
  float sway = uTime * (0.22 + 0.3 * fract(r * 7.31)) + r * 40.0;
  vec3 world = uCentre + (p - 0.5) * uVolume;
  world.x += sin(sway) * 0.07 + sin(sway * 0.37 + 1.7) * 0.1;
  world.z += cos(sway * 0.8) * 0.06;

  // The key light is one soft beam from the upper left; a flake shows where it falls in it.
  vec3 d = world - uBeamFrom;
  float off = length(d - dot(d, uBeamDir) * uBeamDir);
  float beam = exp(-off * off / 2.4);
  float light = uKey * (0.07 + 1.5 * beam);

  // No flake pops in or out: they fade at the top of the air and as they reach the floor.
  light *= smoothstep(0.0, 0.05, p.y) * (1.0 - smoothstep(0.88, 1.0, p.y));

  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;

  // Off the plane of focus a flake is a larger, fainter disc, as the lens would draw it.
  float blur = 1.0 + uDefocus * abs(dist - uFocus) / uFocus;
  float size = (0.016 + 0.012 * fract(r * 3.17)) * blur;
  light /= pow(blur, 1.5);
  vSoft = clamp((blur - 1.0) * 0.5, 0.0, 1.0);

  // On a phone the captions are printed on the backdrop: no bright flakes behind them.
  float screen = 0.5 - 0.5 * gl_Position.y / gl_Position.w;
  light *= smoothstep(uBand.x - 0.02, uBand.x + 0.05, screen) * (1.0 - smoothstep(uBand.y - 0.05, uBand.y + 0.02, screen));

  vLight = light;
  // Capped: a flake drifting close to the lens must not become a screen-filling disc to fill.
  gl_PointSize = clamp(size * uHeight * 0.5 * projectionMatrix[1][1] / dist, 1.5, uMaxSize);
}`

const fragment = /* glsl */ `
uniform vec3 uColor;
varying float vLight;
varying float vSoft;

void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  // A flake in focus is a soft dot; out of focus it is a flat disc.
  float a = smoothstep(1.0, mix(0.1, 0.55, vSoft), d) * min(vLight, 1.0);
  if (a < 0.004) discard;
  // Mostly light, a little cover: snow is white, but it is not a lamp.
  gl_FragColor = vec4(uColor * (vLight * smoothstep(1.0, mix(0.1, 0.55, vSoft), d)), a * 0.45);
}`

/**
 * Snow drifting down through the key light: a few hundred points, moved in the vertex shader.
 * They are bright in the beam and nearly gone outside it. `level` is how far up the studio lights
 * are (1 = up); `still` holds the flakes where they are (reduced motion: a photograph of snow).
 */
export function Snow(p: {
  count: number
  beamFrom: readonly [number, number, number]
  beamAt: readonly [number, number, number]
  level: RefObject<number>
  still: boolean
  /** The low tier: flakes grow less out of focus and are capped smaller, to spare the fill rate of a phone. */
  low: boolean
  reserved: { top: number; bottom: number }
}): JSX.Element {
  const points = useMemo(() => {
    const random = seeded(1224)
    const position = new Float32Array(p.count * 3)
    const seed = new Float32Array(p.count)
    for (let i = 0; i < p.count; i++) {
      position.set([random(), random(), random()], i * 3)
      seed[i] = random()
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(position, 3))
    geometry.setAttribute('aSeed', new BufferAttribute(seed, 1))

    const [fx, fy, fz] = p.beamFrom
    const [ax, ay, az] = p.beamAt
    const material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        // Starts somewhere into the fall, so a still picture is not a grid of seeds.
        uTime: { value: 37 },
        uCentre: { value: CENTRE },
        uVolume: { value: VOLUME },
        uBeamFrom: { value: new Vector3(fx, fy, fz) },
        uBeamDir: { value: new Vector3(ax - fx, ay - fy, az - fz).normalize() },
        uKey: { value: 1 },
        uFocus: { value: 9 },
        uHeight: { value: 800 },
        uBand: { value: new Vector2(-1, 2) },
        uDefocus: { value: p.low ? 1.5 : 3.5 },
        uMaxSize: { value: 24 },
        uColor: { value: new Color(sceneTheme.keyLightColor).multiplyScalar(1.7) },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    })
    const object = new Points(geometry, material)
    object.frustumCulled = false
    object.layers.set(NO_SHADOW_LAYER)
    object.raycast = () => undefined
    return object
    // The beam is where the studio's key light stands: it does not move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.count, p.low])

  useEffect(
    () => () => {
      points.geometry.dispose()
      points.material.dispose()
    },
    [points],
  )

  useFrame(({ camera, size, viewport }, delta) => {
    const u = points.material.uniforms
    if (!p.still) u.uTime.value += Math.min(delta, 0.1) * timeScale.value
    u.uKey.value = p.level.current
    u.uFocus.value = camera.position.length()
    u.uHeight.value = size.height * viewport.dpr
    // In buffer pixels: at most 24 CSS px across on the high tier, 12 on the low.
    u.uMaxSize.value = (p.low ? 12 : 24) * viewport.dpr
    if (size.height > size.width) u.uBand.value.set(p.reserved.top / size.height, 1 - p.reserved.bottom / size.height)
    else u.uBand.value.set(-1, 2)
  })

  return <primitive object={points} />
}
