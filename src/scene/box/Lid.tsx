import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  type Group,
  type PointLight,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { FLOOR_Y, NO_SHADOW_LAYER } from '../GroundShadow'
import { sceneTheme } from '../theme'
import { BODY, LID } from './layout'

/** The lid comes to rest this far open, in radians. */
const OPEN_ANGLE = 1.7
/** The lid's spring: livelier than the UI's, so it visibly swings past and comes back. */
const STIFFNESS = 150
const DAMPING = 9
/** The box trembles this long before the lid goes. */
const RATTLE_SECONDS = 0.32
/** How long after the pop the room lights should come back. */
const LIGHTS_UP_AFTER = 0.75
/** The light inside, in scene-linear units: far above the bloom threshold. */
const FLOOD = 11
const MOTES = 56

/** What the scene tells the box from frame to frame. */
export type LidDrive = {
  /** Light leaking through the gap under the lid, 0..1. */
  leak: number
  /** Set to true to pop the lid. */
  open: boolean
}

/**
 * The cardboard box under the paper: body, lid on a hinge at the back, and the
 * light inside it. `children` are mounted the moment the lid pops, at the
 * centre of the opening, in the box's own space.
 */
export function Lid(p: {
  drive: LidDrive
  /** The box under bone paper is kraft; under kraft paper it is bone. */
  color: string
  /** Mount with the lid already open (the room was past the reveal). */
  startOpen?: boolean
  onOpen(): void
  onLightsUp(): void
  onSettled(): void
  children?: ReactNode
}): JSX.Element {
  const size = useThree((s) => s.size)
  const hinge = useRef<Group>(null)
  const lamp = useRef<PointLight>(null)
  const [opened, setOpened] = useState(p.startOpen ?? false)
  const calls = useRef(p)
  calls.current = p

  const parts = useMemo(() => {
    const card = new MeshStandardMaterial({ color: p.color, roughness: 0.84 })
    const body = new Mesh(new BoxGeometry(BODY.w, BODY.h, BODY.w), card)
    body.position.y = BODY.h / 2
    const lid = new Mesh(new BoxGeometry(LID.w, LID.h, LID.w), card)
    lid.position.set(0, LID.h / 2, LID.w / 2)

    // The light itself: the mouth of the box, and the strip seen through the gap.
    const mouth = new PlaneGeometry(BODY.w - 0.05, BODY.w - 0.05).rotateX(-Math.PI / 2).translate(0, BODY.h + 0.002, 0)
    const strip = new BoxGeometry(BODY.w - 0.012, LID.gap + 0.006, BODY.w - 0.012).translate(0, BODY.h + LID.gap / 2, 0)
    const light = new Mesh(
      mergeGeometries([mouth, strip]),
      new ShaderMaterial({
        uniforms: { uLight: { value: new Color(sceneTheme.lidLight) }, uPower: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vAt;
          void main() {
            vAt = position.xz / ${(BODY.w / 2).toFixed(3)};
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLight;
          uniform float uPower;
          varying vec2 vAt;
          void main() {
            float core = 1.0 - smoothstep(0.0, 1.2, length(vAt));
            gl_FragColor = vec4(uLight * uPower * (0.5 + 0.5 * core), 1.0);
          }`,
      }),
    )
    mouth.dispose()
    strip.dispose()

    // Warm light on the floor around the box.
    const pool = new Mesh(
      new PlaneGeometry(5, 5).rotateX(-Math.PI / 2),
      new ShaderMaterial({
        uniforms: { uLight: { value: new Color(sceneTheme.lidLight) }, uPower: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vAt;
          void main() {
            vAt = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLight;
          uniform float uPower;
          varying vec2 vAt;
          void main() {
            float r = length(vAt);
            float a = 1.0 - smoothstep(0.1, 1.0, r);
            gl_FragColor = vec4(uLight * (uPower * a * a), 1.0);
          }`,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    )
    pool.position.y = FLOOR_Y + 0.003

    // Dust in the light, rising out of the box.
    const seeds = new Float32Array(MOTES * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
    const dust = new BufferGeometry()
    dust.setAttribute('position', new BufferAttribute(new Float32Array(MOTES * 3), 3))
    dust.setAttribute('aSeed', new BufferAttribute(seeds, 4))
    const motes = new Points(
      dust,
      new ShaderMaterial({
        uniforms: { uLight: { value: new Color(sceneTheme.lidLight) }, uAge: { value: 0 }, uSize: { value: 40 } },
        vertexShader: /* glsl */ `
          attribute vec4 aSeed;
          uniform float uAge;
          uniform float uSize;
          varying float vGlow;
          void main() {
            float t = uAge - aSeed.w * 1.4;
            float life = clamp(t / (1.6 + 1.6 * aSeed.z), 0.0, 1.0);
            vec3 p = vec3((aSeed.x - 0.5) * ${(BODY.w * 0.8).toFixed(3)}, ${BODY.h.toFixed(3)}, (aSeed.y - 0.5) * ${(BODY.w * 0.8).toFixed(3)});
            float rise = (1.0 - exp(-2.2 * max(t, 0.0))) * (0.5 + 0.9 * aSeed.z);
            p.y += rise;
            p.xz *= 1.0 + 0.5 * rise;
            p.x += 0.05 * sin(t * 2.3 + aSeed.x * 40.0);
            p.z += 0.05 * cos(t * 1.9 + aSeed.y * 40.0);
            vGlow = t < 0.0 ? 0.0 : sin(3.14159 * sqrt(life)) * (0.5 + 0.5 * sin(t * 9.0 + aSeed.x * 60.0));
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = uSize * (0.5 + aSeed.y) / -mv.z;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLight;
          varying float vGlow;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float a = (1.0 - smoothstep(0.0, 1.0, d));
            gl_FragColor = vec4(uLight * (3.5 * vGlow * a * a), 1.0);
          }`,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    )
    motes.frustumCulled = false
    motes.visible = false

    for (const mesh of [light, pool, motes]) mesh.layers.set(NO_SHADOW_LAYER)
    return { card, body, lid, light, pool, motes }
    // The colour is applied below, so a change of look does not rebuild the box.
  }, [])

  useEffect(() => void parts.card.color.set(p.color), [parts, p.color])
  useEffect(
    () => () => {
      for (const mesh of [parts.body, parts.lid, parts.light, parts.pool, parts.motes]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    },
    [parts],
  )

  const state = useMemo(
    () => ({
      leak: 0,
      flood: p.startOpen ? 1 : 0,
      angle: p.startOpen ? OPEN_ANGLE : 0,
      speed: 0,
      /** Seconds since the pop was asked for; -1 before. */
      since: p.startOpen ? 1e3 : -1,
      popped: p.startOpen ?? false,
      lightsUp: p.startOpen ?? false,
      settled: p.startOpen ?? false,
    }),
    [],
  )

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30)
    if (dt <= 0 || !hinge.current) return
    const s = state

    if (p.drive.open && s.since < 0) s.since = 0
    else if (s.since >= 0) s.since += dt

    let rattle = 0
    if (s.since >= 0 && !s.popped) {
      // The light inside swells and the lid chatters, then it goes.
      const k = s.since / RATTLE_SECONDS
      rattle = 0.014 * k * Math.sin(s.since * 95)
      if (k >= 1) {
        s.popped = true
        s.speed = 13
        setOpened(true)
        calls.current.onOpen()
      }
    }
    if (s.popped) {
      // The pop is short enough for two steps a frame to keep the spring honest.
      for (let i = 0; i < 2; i++) {
        s.speed += (STIFFNESS * (OPEN_ANGLE - s.angle) - DAMPING * s.speed) * (dt / 2)
        s.angle += s.speed * (dt / 2)
      }
      s.flood += (1 - s.flood) * (1 - Math.exp(-dt * 9))
      const after = s.since - RATTLE_SECONDS
      if (!s.lightsUp && after > LIGHTS_UP_AFTER) {
        s.lightsUp = true
        calls.current.onLightsUp()
      }
      if (!s.settled && ((after > 0.6 && Math.abs(s.speed) < 0.04 && Math.abs(OPEN_ANGLE - s.angle) < 0.01) || after > 2.4)) {
        s.settled = true
        calls.current.onSettled()
      }
      parts.motes.visible = after < 6 && !p.startOpen
      parts.motes.material.uniforms.uAge.value = after
      parts.motes.material.uniforms.uSize.value = size.height * 0.085
    }

    const surge = s.since >= 0 && !s.popped ? s.since / RATTLE_SECONDS : 0
    s.leak += (Math.max(p.drive.leak, surge) - s.leak) * (1 - Math.exp(-dt * 6))
    const flicker = 1 + 0.04 * Math.sin(s.since * 11.3) + 0.03 * Math.sin(s.since * 6.1 + 1)

    hinge.current.rotation.x = -(s.angle + rattle)
    hinge.current.position.y = BODY.h + LID.gap + Math.abs(rattle) * 0.6
    parts.light.material.uniforms.uPower.value = (s.leak * s.leak * 6 + s.flood * FLOOD) * flicker
    parts.pool.material.uniforms.uPower.value = (0.1 * s.leak + 0.5 * s.flood) * flicker
    if (lamp.current) {
      // Inside the box until the lid goes, so it cannot light the paper from above.
      lamp.current.position.y = BODY.h - 0.12 + 0.45 * s.flood
      lamp.current.intensity = 3.2 * s.flood * flicker
    }
  })

  return (
    <>
      <primitive object={parts.body} />
      <group ref={hinge} position={[0, BODY.h + LID.gap, -LID.w / 2]}>
        <primitive object={parts.lid} />
      </group>
      <primitive object={parts.light} />
      <primitive object={parts.pool} />
      <primitive object={parts.motes} />
      <pointLight ref={lamp} color={sceneTheme.lidLight} intensity={0} distance={5} decay={2} />
      {opened && <group position={[0, BODY.h, 0]}>{p.children}</group>}
    </>
  )
}
