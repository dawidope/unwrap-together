import { Environment, Lightformer } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, DepthOfField, EffectComposer } from '@react-three/postprocessing'
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  AdditiveBlending,
  HalfFloatType,
  MathUtils,
  ShaderMaterial,
  type DirectionalLight,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three'
import { Cyclorama, EDGE_VAR, edgeColor } from './Cyclorama'
import { DevelopEffect } from './DevelopEffect'
import { Festive, festiveOff } from './festive/Festive'
import { GroundShadow, NO_SHADOW_LAYER } from './GroundShadow'
import { getQualityTier, tierSettings, type Tier } from './quality'
import { reservedFor, sceneTheme, type SetId } from './theme'
import { useEased } from './useEased'

export { FLOOR_Y, NO_SHADOW_LAYER } from './GroundShadow'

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
 * - `dim` (0..1) takes the lights down, in about 600 ms.
 * - `cameraTarget` is where the camera looks; with `cameraEase` a new target is
 *   approached over that many seconds, inside the frame loop.
 * - `dolly` scales the camera distance (1 = the default framing, 0.82 = a slow
 *   push-in). It is eased, and the framing is recomputed on every resize.
 * - `festive` is Christmas in the studio (see `festive/Festive.tsx`): fairy lights out of focus on
 *   the backdrop, snow in the key light, fir and baubles on the floor, bells and sparkles. It is
 *   on unless told otherwise; `'hero'` is the lighter dressing of the landing page, and
 *   `?festive=0` in the address takes it off every stage. It follows `dim` by itself: lights
 *   down is the opening, lights back up is the reveal.
 * - The canvas fills its parent. The colour at its border is published as the
 *   CSS custom property `--stage-edge`; use it as the page background.
 *
 * For children:
 * - The floor is at `FLOOR_Y`. The scene is drawn over a transparent clear and
 *   the backdrop is added behind it afterwards, so do not set
 *   `scene.background` and do not draw a floor of your own.
 * - Everything on layer 0 within 3 units of the floor casts the ground
 *   shadow, as plain geometry. Put on `NO_SHADOW_LAYER` whatever that is wrong
 *   for: Line2 ropes, points and sprites, and geometry moved in its vertex
 *   shader (curling tiles, swaying fringes).
 * - Transparent things blend with the backdrop as they do with each other:
 *   normal blending covers it, `AdditiveBlending` adds light to it. Other
 *   blend modes are not accounted for.
 * - Light sources glow only above `sceneTheme.bloom.threshold`.
 */
export function Stage(p: {
  set: 'day' | 'evening'
  dim: number
  children: ReactNode
  cameraTarget?: [number, number, number]
  dolly?: number
  /** Seconds a change of `cameraTarget` takes. 0 (the default) cuts to it. */
  cameraEase?: number
  festive?: boolean | 'hero'
  /** Where on the canvas the subject sits and how large; the default centres it (see `Framing`). */
  framing?: (width: number, height: number) => Framing
}): JSX.Element {
  const tier = useMemo(getQualityTier, [])
  const quality = tierSettings[tier]
  const target = p.cameraTarget ?? DEFAULT_TARGET
  const festive = useMemo(festiveOff, []) ? false : (p.festive ?? true)

  const develop = useMemo(
    () =>
      new DevelopEffect({
        grain: sceneTheme.grain,
        feather: sceneTheme.feather,
        saturation: sceneTheme.saturation,
      }),
    [],
  )
  useEffect(() => () => develop.dispose(), [develop])

  // The page has its colour before the first frame is drawn, and gets its old
  // one back when the stage goes away. From then on the backdrop keeps it in step.
  // Counts the times the GPU gave the context back after losing it (Android does, in the background).
  const [restored, setRestored] = useState(0)

  // How far the subject stands from where the default framing would put it, as shares of the
  // canvas: the pool of light on the backdrop moves with it.
  const shift = useRef<[number, number]>([0, 0])

  // The page's own layers follow the render budget too (see theme.css, `[data-tier=low]`).
  useLayoutEffect(() => {
    document.documentElement.dataset.tier = tier
    return () => {
      delete document.documentElement.dataset.tier
    }
  }, [tier])

  const first = useRef({ set: p.set, dim: p.dim })
  useLayoutEffect(() => {
    const style = document.documentElement.style
    const before = style.getPropertyValue(EDGE_VAR)
    style.setProperty(EDGE_VAR, edgeColor(first.current.set, first.current.dim))
    return () => {
      if (before) style.setProperty(EDGE_VAR, before)
      else style.removeProperty(EDGE_VAR)
    }
  }, [])

  return (
    <Canvas
      flat
      dpr={quality.dpr}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      camera={{ fov: FOV, near: 0.5, far: 80, position: [0, 2.5, 9] }}
      onCreated={({ gl }) => {
        prepare(gl)
        // A lost and restored context comes back with a new state object from three (its own
        // listener runs first), and the studio's light, baked once, is gone with the old one.
        // Set the renderer up again and bake the light again.
        gl.domElement.addEventListener('webglcontextrestored', () => {
          prepare(gl)
          setRestored((n) => n + 1)
        })
      }}
      style={{ position: 'absolute', inset: 0, background: `var(${EDGE_VAR})` }}
    >
      <CameraRig target={target} dolly={p.dolly ?? 1} ease={p.cameraEase ?? 0} framing={p.framing ?? centred} shift={shift} />
      <Studio set={p.set} dim={p.dim} tier={tier} develop={develop} restored={restored} shift={shift} />
      {festive && (
        <Festive
          hero={festive === 'hero'}
          set={p.set}
          dim={p.dim}
          target={target}
          tier={tier}
          develop={develop}
          beamFrom={KEY_POSITION}
        />
      )}
      {p.children}
      <Develop tier={tier} target={target} develop={develop} />
    </Canvas>
  )
}

/** The renderer as every stage wants it: the scene is drawn over nothing; the develop effect puts the backdrop behind it. */
function prepare(gl: WebGLRenderer) {
  gl.setClearColor(0x000000, 0)
  lightAddsNoCover(gl)
}

/**
 * The alpha of the frame says how much of each pixel the scene covers, and the
 * backdrop fills the rest. Additive draws (sparks, glows) add light, not
 * cover, but three's additive blending also adds their alpha, which would
 * push the backdrop out from behind every spark. This keeps the alpha as it
 * was for additive draws, so any material with `AdditiveBlending` just works.
 */
function lightAddsNoCover(gl: WebGLRenderer) {
  const context = gl.getContext()
  const setMaterial = gl.state.setMaterial.bind(gl.state)
  gl.state.setMaterial = (...args) => {
    setMaterial(...args)
    const material = args[0]
    if (material.blending === AdditiveBlending) {
      context.blendFuncSeparate(
        material.premultipliedAlpha ? context.ONE : context.SRC_ALPHA,
        context.ONE,
        context.ZERO,
        context.ONE,
      )
    }
  }
}

function Studio(p: { set: SetId; dim: number; tier: Tier; develop: DevelopEffect; restored: number; shift: RefObject<[number, number]> }) {
  const scene = useThree((s) => s.scene)
  const key = useRef<DirectionalLight>(null)
  const fill = useRef<DirectionalLight>(null)
  const eased = useEased(MathUtils.clamp(p.dim, 0, 1), sceneTheme.dimSeconds)
  const look = sceneTheme[p.set]
  const shadow = useRef<number>(look.shadow.opacity)

  useFrame(() => {
    const d = eased.current
    // Directional key and softbox key go down together, so the light on the
    // subject lands on `dimTo`.
    const level = MathUtils.lerp(1, sceneTheme.dimTo, d)
    if (key.current) key.current.intensity = look.key * level
    if (fill.current) fill.current.intensity = look.fill * level
    scene.environmentIntensity = look.env * level
    shadow.current = MathUtils.lerp(look.shadow.opacity, look.shadow.opacityDimmed, d)
  })

  return (
    <>
      <Cyclorama set={p.set} dim={eased} develop={p.develop} shift={p.shift} />
      {/* A new key after a context restore: a fresh cube map, baked again. */}
      <Softboxes key={p.restored} />
      <directionalLight ref={key} position={KEY_POSITION} color={sceneTheme.keyLightColor} />
      <directionalLight ref={fill} position={[5, 2.5, 5]} color={sceneTheme.fillLightColor} />

      <GroundShadow
        from={SHADOW_FROM}
        reach={3}
        blur={p.tier === 'high' ? 0.3 : 0.34}
        resolution={p.tier === 'high' ? 512 : 256}
        every={p.tier === 'high' ? 1 : 2}
        opacity={shadow}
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

/** Where the subject sits on the canvas, and how large. */
export interface Framing {
  /** The middle of the subject, as shares of the canvas width and height from the top left. */
  x: number
  y: number
  /** The most of the canvas height, and of its width, the subject may take. */
  tall: number
  wide: number
}

/**
 * The framing every gift page has: the subject in the middle 60% of the height; on a phone, in
 * the middle of the band between the header (top 150 px) and the caption strip (bottom 230 px).
 */
export function centred(width: number, height: number): Framing {
  const { top, bottom } = reservedFor(height)
  if (height <= width) return { x: 0.5, y: 0.5, tall: 0.6, wide: 0.9 }
  return {
    x: 0.5,
    y: 0.5 - (bottom - top) / 2 / height,
    tall: MathUtils.clamp((height - top - bottom) / height, 0.35, 0.6),
    wide: 0.9,
  }
}

/**
 * Frames the subject: it stays inside the middle 60% of the height, and on a
 * phone it is centred in the band between the header (top 150 px) and the
 * caption strip (bottom 230 px). `dolly` scales the distance from there.
 */
function CameraRig({
  target,
  dolly,
  ease,
  framing: frame,
  shift,
}: {
  target: Vec3
  dolly: number
  ease: number
  framing: (width: number, height: number) => Framing
  shift: RefObject<[number, number]>
}) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const eased = useEased(dolly, sceneTheme.dollySeconds)
  const [tx, ty, tz] = target
  // Where the camera looks right now: on the target, or on its way there when `ease` is set.
  const aim = useRef<Vec3>([tx, ty, tz])
  // Distance for dolly = 1, and the dolly the camera was last placed at.
  const framing = useRef({ distance: 0, placed: Number.NaN })

  useLayoutEffect(() => {
    const { width, height } = size
    const want = frame(width, height)
    const usual = centred(width, height)

    // Distance at which a sphere of `subjectRadius` fits the band and the width.
    const half = Math.tan(MathUtils.degToRad(FOV) / 2)
    const fit = (share: number) => sceneTheme.subjectRadius / Math.sin(Math.atan(half * share))
    framing.current = {
      distance: Math.max(fit(want.tall), fit((width / height) * want.wide)),
      placed: Number.NaN,
    }

    camera.layers.enable(NO_SHADOW_LAYER)

    // Slide the picture so the subject sits where it is wanted.
    const dx = (0.5 - want.x) * width
    const dy = (0.5 - want.y) * height
    if (dx || dy) camera.setViewOffset(width, height, dx, dy, width, height)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
    shift.current[0] = want.x - usual.x
    shift.current[1] = want.y - usual.y
  }, [camera, size, frame, shift])

  useFrame((_, delta) => {
    const f = framing.current
    const a = aim.current
    // The aim follows the target on the same curve as the dolly, in the frame loop: no React render.
    if (a[0] !== tx || a[1] !== ty || a[2] !== tz) {
      const k = ease > 0 ? 1 - Math.exp((-4.6 / ease) * Math.min(delta, 0.1)) : 1
      a[0] += (tx - a[0]) * k
      a[1] += (ty - a[1]) * k
      a[2] += (tz - a[2]) * k
      if (Math.hypot(tx - a[0], ty - a[1], tz - a[2]) < 0.002) {
        a[0] = tx
        a[1] = ty
        a[2] = tz
      }
      f.placed = Number.NaN
    }
    if (f.placed === eased.current) return
    f.placed = eased.current
    const distance = f.distance * eased.current
    camera.position.set(
      a[0],
      a[1] + Math.sin(ELEVATION) * distance,
      a[2] + Math.cos(ELEVATION) * distance,
    )
    camera.lookAt(a[0], a[1], a[2])
  })

  return null
}

/**
 * Keeps the depth of field to the foreground. The frame is mostly empty paper,
 * which has no depth; left at "infinitely far" it would be blurred at full
 * strength and smear the subject's outline over the backdrop. Drawn last,
 * this pulls every depth beyond the focus plane back onto it, so only what is
 * nearer than the subject goes soft.
 */
function FocusFill({ target }: { target: Vec3 }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
        fragmentShader:
          'uniform float uDepth; void main() { gl_FragDepth = uDepth; gl_FragColor = vec4(0.0); }',
        uniforms: { uDepth: { value: 1 } },
        transparent: true,
        colorWrite: false,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  const [tx, ty, tz] = target

  useFrame(({ camera }) => {
    const { near, far } = camera as PerspectiveCamera
    const { x, y, z: cz } = camera.position
    const z = MathUtils.clamp(Math.hypot(x - tx, y - ty, cz - tz), near, far)
    material.uniforms.uDepth.value = (far * (z - near)) / (z * (far - near))
  })

  return (
    <mesh frustumCulled={false} renderOrder={1e6} layers={NO_SHADOW_LAYER} material={material}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[FULL_SCREEN, 3]} />
      </bufferGeometry>
    </mesh>
  )
}

/** One triangle that covers the whole viewport. */
const FULL_SCREEN = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0])

/** The film look: depth of field (high tier), bloom for light sources, then the develop effect. */
function Develop({ tier, target, develop }: { tier: Tier; target: Vec3; develop: DevelopEffect }) {
  const { bloom } = sceneTheme

  return (
    <>
      {tierSettings[tier].dof && <FocusFill target={target} />}
      <EffectComposer multisampling={tier === 'high' ? 4 : 0} frameBufferType={HalfFloatType}>
        {tierSettings[tier].dof && (
          <DepthOfField target={target} worldFocusRange={8} bokehScale={2.2} />
        )}
        <Bloom
          mipmapBlur
          levels={tier === 'high' ? 8 : 5}
          luminanceThreshold={bloom.threshold}
          luminanceSmoothing={bloom.smoothing}
          intensity={bloom.intensity}
          radius={bloom.radius}
        />
        <primitive object={develop} />
      </EffectComposer>
    </>
  )
}
