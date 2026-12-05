import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, type JSX, type RefObject } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector3 } from 'three'
import { NO_SHADOW_LAYER } from '../GroundShadow'
import { timeScale } from '../slowmo'
import { sceneTheme } from '../theme'
import { seeded } from './geometry'

/** Seconds from the first sparkle to the last one going out. */
const LIFE = 2.6

/** One shower: `age` is seconds since it began (negative: none is falling), around this point. */
export interface Shower {
  age: number
  x: number
  y: number
  z: number
}

const vertex = /* glsl */ `
attribute vec4 aSeed;
uniform float uAge;
uniform vec3 uOrigin;
uniform float uHeight;
varying float vLight;

void main() {
  // Each sparkle starts on a ring round the gift, facing the camera, so the gift itself stays clear.
  float angle = aSeed.x * 6.2832;
  float reach = 0.5 + 0.7 * aSeed.y;
  vec3 dir = vec3(cos(angle), sin(angle) * 0.85, (aSeed.z - 0.4) * 0.6);
  float born = aSeed.z * 0.55;
  float span = 1.2 + 0.8 * aSeed.w;
  float t = uAge - born;
  float life = clamp(t / span, 0.0, 1.0);

  // It drifts outwards, slowing, lifts a little and then sinks.
  vec3 world = uOrigin + dir * (reach + 0.28 * (1.0 - exp(-2.2 * max(t, 0.0))));
  world.y += 0.12 * t - 0.11 * t * t;

  float glint = 0.5 + 0.5 * sin(t * (11.0 + 12.0 * aSeed.w) + aSeed.x * 40.0);
  vLight = step(0.0, t) * smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.5, 1.0, life)) * (0.35 + 0.65 * glint);

  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = 0.07 + 0.07 * aSeed.y;
  gl_PointSize = max(size * uHeight * 0.5 * projectionMatrix[1][1] / -mv.z, 2.0);
}`

const fragment = /* glsl */ `
uniform vec3 uColor;
varying float vLight;

void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = length(q);
  // A hot core and four fine rays: a glint, not a blob.
  float core = pow(max(0.0, 1.0 - d * 2.4), 2.0);
  float rays = max(0.0, 1.0 - abs(q.x) * abs(q.y) * 90.0) * pow(max(0.0, 1.0 - d), 3.0) * 0.55;
  float a = (core + rays) * vLight;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * a, 1.0);
}`

/**
 * A short shower of tiny golden sparkles round the gift as the lights come back up. Light only:
 * additive, on the no-shadow layer, bright enough to bloom. Drawn only while a shower is falling.
 */
export function Sparkles(p: { count: number; shower: RefObject<Shower> }): JSX.Element {
  const points = useMemo(() => {
    const random = seeded(77)
    const seed = new Float32Array(p.count * 4)
    for (let i = 0; i < seed.length; i++) seed[i] = random()
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(p.count * 3), 3))
    geometry.setAttribute('aSeed', new BufferAttribute(seed, 4))
    const material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        uAge: { value: 0 },
        uOrigin: { value: new Vector3() },
        uHeight: { value: 800 },
        // Well over the bloom threshold: the core of each one glows.
        uColor: { value: new Color(sceneTheme.lidLight).multiplyScalar(9) },
      },
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    })
    const object = new Points(geometry, material)
    object.frustumCulled = false
    object.visible = false
    object.layers.set(NO_SHADOW_LAYER)
    object.raycast = () => undefined
    return object
  }, [p.count])

  useEffect(
    () => () => {
      points.geometry.dispose()
      points.material.dispose()
    },
    [points],
  )

  useFrame(({ size, viewport }, delta) => {
    const s = p.shower.current
    if (s.age < 0) {
      points.visible = false
      return
    }
    s.age += Math.min(delta, 0.1) * timeScale.value
    if (s.age > LIFE) {
      s.age = -1
      points.visible = false
      return
    }
    const u = points.material.uniforms
    u.uAge.value = s.age
    u.uOrigin.value.set(s.x, s.y, s.z)
    u.uHeight.value = size.height * viewport.dpr
    points.visible = true
  })

  return <primitive object={points} />
}
