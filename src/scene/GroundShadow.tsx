import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  Color,
  DoubleSide,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from 'three'

/**
 * Objects on this layer are drawn by the scene camera but cast no ground
 * shadow. The set itself lives here; particles that should not darken the
 * paper belong here too.
 */
export const NO_SHADOW_LAYER = 1

/** Height of the floor the set stands on. Things rest on it; nothing is drawn below it. */
export const FLOOR_Y = 0

/** Side of the square of floor, centred on the origin, that can receive shadow. */
const AREA = 12

const screenVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const blurFragment = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  float a = texture2D(tMap, vUv).a * 0.1633;
  a += (texture2D(tMap, vUv - uStep).a + texture2D(tMap, vUv + uStep).a) * 0.1531;
  a += (texture2D(tMap, vUv - 2.0 * uStep).a + texture2D(tMap, vUv + 2.0 * uStep).a) * 0.12245;
  a += (texture2D(tMap, vUv - 3.0 * uStep).a + texture2D(tMap, vUv + 3.0 * uStep).a) * 0.0918;
  a += (texture2D(tMap, vUv - 4.0 * uStep).a + texture2D(tMap, vUv + 4.0 * uStep).a) * 0.051;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`

const floorVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const floorFragment = /* glsl */ `
uniform sampler2D tMap;
uniform float uOpacity;
uniform vec2 uSize;
uniform float uFeather;
varying vec2 vUv;
void main() {
  // Fade out before the rim of the square so it never shows as an edge,
  vec2 rim = smoothstep(0.0, 0.08, min(vUv, 1.0 - vUv));
  // and before the border of the canvas, where the page colour takes over.
  vec2 at = gl_FragCoord.xy / uSize;
  vec2 border = min(at, 1.0 - at) * uSize / min(uSize.x, uSize.y);
  float inside = smoothstep(0.0, uFeather, min(border.x, border.y));
  float shadow = texture2D(tMap, vec2(vUv.x, 1.0 - vUv.y)).a;
  // Black with alpha: it covers the paper, so the paper under it gets darker by
  // that share, whatever its colour.
  gl_FragColor = vec4(0.0, 0.0, 0.0, shadow * uOpacity * rim.x * rim.y * inside);
}`

/**
 * The shadow on the paper: darkest where the subject touches it, running long
 * and soft away from `from`, and fading with the height of whatever casts it.
 *
 * It needs no shadow maps and no lights. The scene is drawn once, small, from
 * under the floor along the direction of the light, keeping only how close
 * each surface is to the floor; that picture is blurred and laid on the floor.
 * The cost is one depth pass and four blur passes at `resolution`.
 *
 * The depth pass draws every object on layer 0 with a plain depth material.
 * That is wrong for lines with screen-space width (Line2), points and sprites,
 * and for geometry moved in its vertex shader, which would cast the shape it
 * had before it moved. Put those on `NO_SHADOW_LAYER`.
 */
export function GroundShadow(p: {
  /** Where the light that casts the shadow stands. */
  from: [number, number, number]
  /** Height above the floor at which things stop casting. */
  reach: number
  /** Softness, in world units. */
  blur: number
  resolution: number
  /** How dark the shadow is, 0..1; read every frame. */
  opacity: RefObject<number>
  /** Capture the shadow every this many frames (1 = every frame). */
  every: number
  /** Width of the band along the canvas border in which the shadow dissolves, as a share of the short side. */
  feather: number
}) {
  const [fx, fy, fz] = p.from

  const rig = useMemo(() => {
    const target = new WebGLRenderTarget(p.resolution, p.resolution)
    const scratch = new WebGLRenderTarget(p.resolution, p.resolution, { depthBuffer: false })

    // Under the floor, looking straight up; the lean is added in the projection.
    const camera = new OrthographicCamera(-AREA / 2, AREA / 2, AREA / 2, -AREA / 2, 0, p.reach)
    camera.position.y = FLOOR_Y
    camera.rotation.x = Math.PI / 2
    camera.updateMatrixWorld()

    // Keeps the surface nearest the floor and writes its closeness as alpha.
    const depth = new MeshDepthMaterial({ side: DoubleSide })
    depth.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
        'float near = 1.0 - fragCoordZ; gl_FragColor = vec4( 0.0, 0.0, 0.0, near * sqrt( near ) );',
      )
    }

    const blur = new ShaderMaterial({
      vertexShader: screenVertex,
      fragmentShader: blurFragment,
      uniforms: { tMap: { value: null }, uStep: { value: new Vector2() } },
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    })
    const screen = new Mesh(new PlaneGeometry(2, 2), blur)
    screen.frustumCulled = false

    const floorGeometry = new PlaneGeometry(AREA, AREA).rotateX(-Math.PI / 2)
    const floor = new ShaderMaterial({
      vertexShader: floorVertex,
      fragmentShader: floorFragment,
      uniforms: {
        tMap: { value: target.texture },
        uOpacity: { value: 1 },
        uSize: { value: new Vector2(1, 1) },
        uFeather: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    })

    return { target, scratch, camera, depth, blur, screen, floorGeometry, floor, clear: new Color() }
  }, [p.resolution, p.reach])

  useEffect(
    () => () => {
      rig.target.dispose()
      rig.scratch.dispose()
      rig.depth.dispose()
      rig.blur.dispose()
      rig.screen.geometry.dispose()
      rig.floorGeometry.dispose()
      rig.floor.dispose()
    },
    [rig],
  )

  // Lean the view towards the light: a point at height h lands h * (x, z) / y
  // further from it. View space here is x = world x, y = world z, -z = height.
  useEffect(() => {
    const { camera } = rig
    camera.updateProjectionMatrix()
    camera.projectionMatrix.multiply(
      new Matrix4().set(1, 0, fx / fy, 0, 0, 1, fz / fy, 0, 0, 0, 1, 0, 0, 0, 0, 1),
    )
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }, [rig, fx, fy, fz])

  useEffect(() => {
    rig.floor.uniforms.uFeather.value = p.feather
  }, [rig, p.feather])

  // After the scene's own updates (priority 0), before the composer draws (1),
  // so the shadow belongs to the frame it is shown in.
  const frame = useRef(0)
  useFrame(({ gl, scene }) => {
    const { target, scratch, camera, depth, blur, screen } = rig
    rig.floor.uniforms.uOpacity.value = p.opacity.current
    gl.getDrawingBufferSize(rig.floor.uniforms.uSize.value)
    if (frame.current++ % p.every !== 0) return

    const background = scene.background
    const override = scene.overrideMaterial
    const alpha = gl.getClearAlpha()
    gl.getClearColor(rig.clear)

    scene.background = null
    scene.overrideMaterial = depth
    gl.setClearColor(0x000000, 0)
    gl.setRenderTarget(target)
    gl.clear()
    gl.render(scene, camera)
    scene.overrideMaterial = override
    scene.background = background

    // Two rounds, wide then narrow, so the taps of the first do not show.
    const step = p.blur / AREA / 4
    for (let round = 0; round < 2; round++) {
      const spread = round === 0 ? 1 : 0.4
      blur.uniforms.tMap.value = target.texture
      blur.uniforms.uStep.value.set(step * spread, 0)
      gl.setRenderTarget(scratch)
      gl.render(screen, camera)
      blur.uniforms.tMap.value = scratch.texture
      blur.uniforms.uStep.value.set(0, step * spread)
      gl.setRenderTarget(target)
      gl.render(screen, camera)
    }

    gl.setRenderTarget(null)
    gl.setClearColor(rig.clear, alpha)
  }, 0.5)

  return (
    <mesh
      position-y={FLOOR_Y}
      geometry={rig.floorGeometry}
      material={rig.floor}
      layers={NO_SHADOW_LAYER}
      renderOrder={-900}
    />
  )
}
