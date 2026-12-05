import { Environment, Lightformer } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, DepthOfField, EffectComposer } from '@react-three/postprocessing'
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type JSX,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  HalfFloatType,
  MathUtils,
  type DirectionalLight,
  type PerspectiveCamera,
} from 'three'
import { Cyclorama, EDGE_VAR, edgeColor } from './Cyclorama'
import { DevelopEffect } from './DevelopEffect'
import { GroundShadow, NO_SHADOW_LAYER } from './GroundShadow'
import { getQualityTier, tierSettings, type Tier } from './quality'
import { sceneTheme, type SetId } from './theme'

type Vec3 = [number, number, number]

const DEFAULT_TARGET: Vec3 = [0, 0.6, 0]

/** Lens and camera height: a short tele, looking slightly down on the subject. */
const FOV = 26
const ELEVATION = MathUtils.degToRad(15)

/** The key light: upper left, in front, about 45 degrees up. */
const KEY_POSITION: Vec3 = [-5, 6, 3.5]
/**
 * Where the long shadow is cast from. It sits a little behind the subject so
 * the shadow runs to the lower right of the frame, towards the camera, as it
 * does in the mockup; the key light itself shades the faces from the front.
 */
const SHADOW_FROM: Vec3 = [-3.7, 5, -3]

/**
 * The studio every scene stands in: seamless backdrop, one big soft light,
 * a long soft shadow and the film look.
 *
 * `dim` (0..1) takes the lights down over 600 ms. The canvas fills its parent;
 * the colour at its border is published as the CSS custom property
 * `--stage-edge`, for the page background.
 */
export function Stage(p: {
  set: 'day' | 'evening'
  dim: number
  children: ReactNode
  cameraTarget?: [number, number, number]
}): JSX.Element {
  const tier = useMemo(getQualityTier, [])
  const quality = tierSettings[tier]
  const target = p.cameraTarget ?? DEFAULT_TARGET
  // What the page shows until the first frame is drawn.
  const firstEdge = useMemo(() => edgeColor(p.set, p.dim), [p.set, p.dim])

  return (
    <Canvas
      flat
      dpr={quality.dpr}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      camera={{ fov: FOV, near: 0.5, far: 80, position: [0, 2.5, 9] }}
      style={{ position: 'absolute', inset: 0, background: `var(${EDGE_VAR}, ${firstEdge})` }}
    >
      <CameraRig target={target} />
      <Studio set={p.set} dim={p.dim} tier={tier} />
      {p.children}
      <Develop tier={tier} target={target} />
    </Canvas>
  )
}

/** Eases a 0..1 value towards its target over a fixed time. */
function useEased(target: number, seconds: number): RefObject<number> {
  const value = useRef(target)
  const tween = useRef({ from: target, to: target, t: 1 })

  useEffect(() => {
    tween.current = { from: value.current, to: target, t: 0 }
  }, [target])

  useFrame((_, delta) => {
    const tw = tween.current
    if (tw.t >= 1) return
    tw.t = Math.min(1, tw.t + delta / seconds)
    value.current = MathUtils.lerp(tw.from, tw.to, MathUtils.smoothstep(tw.t, 0, 1))
  }, -1)

  return value
}

function Studio({ set, dim, tier }: { set: SetId; dim: number; tier: Tier }) {
  const scene = useThree((s) => s.scene)
  const key = useRef<DirectionalLight>(null)
  const fill = useRef<DirectionalLight>(null)
  const eased = useEased(MathUtils.clamp(dim, 0, 1), sceneTheme.dimSeconds)
  const look = sceneTheme[set]

  useFrame(() => {
    const d = eased.current
    const level = MathUtils.lerp(1, sceneTheme.dimTo, d)
    if (key.current) key.current.intensity = look.key * level
    if (fill.current) fill.current.intensity = look.fill * level
    scene.environmentIntensity = MathUtils.lerp(look.env, look.envDimmed, d)
  })

  return (
    <>
      <Cyclorama set={set} dim={eased} />
      <Softboxes />

      <directionalLight ref={key} position={KEY_POSITION} color={sceneTheme.keyLightColor} />
      <directionalLight ref={fill} position={[5, 2.5, 5]} color={sceneTheme.fillLightColor} />

      <GroundShadow
        from={SHADOW_FROM}
        reach={3}
        blur={tier === 'high' ? 0.3 : 0.34}
        resolution={tier === 'high' ? 512 : 256}
        color={look.shadow.color}
        opacity={look.shadow.opacity}
        feather={sceneTheme.feather}
      />
    </>
  )
}

/**
 * The light of the studio, built from panels instead of a photograph: a large
 * key softbox upper left in front, a weak fill on the right, a rim strip
 * behind, and the grey of the room. Rendered once into a small cube map.
 */
const Softboxes = memo(function Softboxes() {
  return (
    <Environment resolution={256} frames={1}>
      <color attach="background" args={['#958C7E']} />
      <Lightformer
        form="rect"
        color={sceneTheme.keyLightColor}
        intensity={4.5}
        position={KEY_POSITION}
        scale={[7, 7]}
      />
      <Lightformer
        form="rect"
        color={sceneTheme.fillLightColor}
        intensity={0.9}
        position={[7, 2, 3]}
        scale={[8, 8]}
      />
      <Lightformer
        form="rect"
        color={sceneTheme.keyLightColor}
        intensity={3}
        position={[4, 4.5, -6]}
        scale={[1.2, 8]}
      />
    </Environment>
  )
})

/**
 * Frames the subject: it stays inside the middle 60% of the height, and on a
 * phone it is centred in the band between the header (top 150 px) and the
 * caption strip (bottom 230 px).
 */
function CameraRig({ target }: { target: Vec3 }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const [tx, ty, tz] = target

  useLayoutEffect(() => {
    const { width, height } = size
    const { top, bottom } = sceneTheme.reserved
    const phone = height > width
    const band = phone ? MathUtils.clamp((height - top - bottom) / height, 0.35, 0.6) : 0.6

    // Distance at which a sphere of `subjectRadius` fits the band and the width.
    const half = Math.tan(MathUtils.degToRad(FOV) / 2)
    const fit = (share: number) => sceneTheme.subjectRadius / Math.sin(Math.atan(half * share))
    const distance = Math.max(fit(band), fit((width / height) * 0.9))

    camera.layers.enable(NO_SHADOW_LAYER)
    camera.position.set(
      tx,
      ty + Math.sin(ELEVATION) * distance,
      tz + Math.cos(ELEVATION) * distance,
    )
    camera.lookAt(tx, ty, tz)

    // Lift the picture so the subject sits in the middle of the free band.
    const lift = phone ? (bottom - top) / 2 : 0
    if (lift) camera.setViewOffset(width, height, 0, lift, width, height)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
  }, [camera, size, tx, ty, tz])

  return null
}

/** The film look: depth of field (high tier), bloom for light sources, AgX and grain. */
function Develop({ tier, target }: { tier: Tier; target: Vec3 }) {
  const develop = useMemo(
    () => new DevelopEffect({
        grain: sceneTheme.grain,
        feather: sceneTheme.feather,
        saturation: sceneTheme.saturation,
      }),
    [],
  )
  useEffect(() => () => develop.dispose(), [develop])
  const { bloom } = sceneTheme

  return (
    <EffectComposer multisampling={tier === 'high' ? 4 : 2} frameBufferType={HalfFloatType}>
      {tierSettings[tier].dof && (
        <DepthOfField target={target} worldFocusRange={3.2} bokehScale={2.2} />
      )}
      <Bloom
        mipmapBlur
        luminanceThreshold={bloom.threshold}
        luminanceSmoothing={bloom.smoothing}
        intensity={bloom.intensity}
        radius={bloom.radius}
      />
      <primitive object={develop} />
    </EffectComposer>
  )
}
