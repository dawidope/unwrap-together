import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import {
  AdditiveBlending,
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
import { BODY, LID, SEAM_Y } from './layout'

/**
 * The lid comes to rest this far open, in radians: just short of upright, so
 * it stays inside a phone's frame and shows the camera its lit inside.
 */
const OPEN_ANGLE = 1.38
/** The lid's spring: livelier than the UI's, so it visibly swings past and comes back. */
const STIFFNESS = 150
const DAMPING = 9
/** The box trembles this long before the lid goes. */
const RATTLE_SECONDS = 0.32
/** How long after the pop the room lights should come back. */
const LIGHTS_UP_AFTER = 0.75
/** The light inside, in scene-linear units: far above the bloom threshold. */
const FLOOD = 11
/** The light lies this far below the rim of the box. */
const LIGHT_DEPTH = 0.1
/** Inner faces are this much darker than the outside of the cardboard. */
const INSIDE = 0.6
const MOTES = 56

/** What the scene tells the box from frame to frame. */
export type LidDrive = {
  /** Light leaking through the gap under the lid, 0..1. */
  leak: number
  /** Set to true to pop the lid. */
  open: boolean
}

/** What comes out of the box: a node, or a function of whether the lid has popped. */
export type Reveal = ReactNode | ((opened: boolean) => ReactNode)

function shaded(geometry: BufferGeometry, shade: number): BufferGeometry {
  const colours = new Float32Array(geometry.attributes.position.count * 3).fill(shade)
  return geometry.setAttribute('color', new BufferAttribute(colours, 3))
}

function merged(pieces: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(pieces)
  for (const piece of pieces) piece.dispose()
  return geometry
}

/**
 * Four walls with a thickness, standing on y = 0 and open at the top: outer
 * faces, a rim, and inner faces reaching `inner` down from the rim.
 */
function walls(w: number, h: number, wall: number, inner: number): BufferGeometry[] {
  const pieces: BufferGeometry[] = []
  for (let k = 0; k < 4; k++) {
    const turn = (k * Math.PI) / 2
    pieces.push(
      shaded(new PlaneGeometry(w, h).translate(0, h / 2, w / 2).rotateY(turn), 1),
      shaded(new PlaneGeometry(w, wall).rotateX(-Math.PI / 2).translate(0, h, w / 2 - wall / 2).rotateY(turn), 0.9),
      shaded(new PlaneGeometry(w - 2 * wall, inner).rotateY(Math.PI).translate(0, h - inner / 2, w / 2 - wall).rotateY(turn), INSIDE),
    )
  }
  return pieces
}

/**
 * The cardboard box under the paper: an open body, a hollow lid on a hinge at
 * the back, and the light inside. `children` are mounted from the start, kept
 * small inside the closed box so that their shaders and textures are ready,
 * and placed at the centre of the opening, in the box's own space, when the
 * lid pops.
 */
export function Lid(p: {
  drive: LidDrive
  color: string
  /** Mount with the lid already open (the room was past the reveal). The three callbacks fire at once. */
  startOpen?: boolean
  onOpen(): void
  onLightsUp(): void
  onSettled(): void
  children?: Reveal
}): JSX.Element {
  const size = useThree((s) => s.size)
  const hinge = useRef<Group>(null)
  const slot = useRef<Group>(null)
  const lamp = useRef<PointLight>(null)
  const [opened, setOpened] = useState(p.startOpen ?? false)
  const calls = useRef(p)
  calls.current = p

  const parts = useMemo(() => {
    const card = new MeshStandardMaterial({ roughness: 0.84, vertexColors: true })

    // The body also has a bottom, for the ground shadow, which is taken from below.
    const body = new Mesh(
      merged([
        ...walls(BODY.w, BODY.h, BODY.wall, LIGHT_DEPTH + 0.02),
        shaded(new PlaneGeometry(BODY.w, BODY.w).rotateX(Math.PI / 2).translate(0, 0.001, 0), 1),
      ]),
      card,
    )

    // The lid is the same shape upside down, with a top; its hinge is the back edge of its skirt.
    const inner = LID.w - 2 * LID.wall
    const lid = new Mesh(
      merged([
        ...walls(LID.w, LID.h, LID.wall, LID.h - LID.wall).map((piece) => piece.rotateX(Math.PI).translate(0, LID.h, 0)),
        shaded(new PlaneGeometry(LID.w, LID.w).rotateX(-Math.PI / 2).translate(0, LID.h, 0), 1),
        shaded(new PlaneGeometry(inner, inner).rotateX(Math.PI / 2).translate(0, LID.h - LID.wall, 0), INSIDE),
      ]).translate(0, 0, LID.w / 2),
      card,
    )

    // The light itself: a sheet of it down inside the box, and a band round the box seen through the gap under the lid.
    const sheet = BODY.w - 2 * BODY.wall
    const band: BufferGeometry[] = []
    for (let k = 0; k < 4; k++) {
      band.push(
        new PlaneGeometry(BODY.w + 0.006, LID.gap + 0.006)
          .translate(0, SEAM_Y + LID.gap / 2, BODY.w / 2 + 0.003)
          .rotateY((k * Math.PI) / 2),
      )
    }
    const light = new Mesh(
      merged([new PlaneGeometry(sheet, sheet).rotateX(-Math.PI / 2).translate(0, BODY.h - LIGHT_DEPTH, 0), ...band]),
      new ShaderMaterial({
        uniforms: { uLight: { value: new Color(sceneTheme.lidLight) }, uPower: { value: 0 }, uBand: { value: 1 } },
        vertexShader: /* glsl */ `
          uniform float uBand;
          varying vec2 vAt;
          varying float vShare;
          void main() {
            vAt = position.xz / ${(BODY.w / 2).toFixed(3)};
            // The band round the box is the light seen through the gap; with the lid off there is no gap.
            vShare = position.y > ${(BODY.h - LIGHT_DEPTH + 0.005).toFixed(3)} ? uBand : 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLight;
          uniform float uPower;
          varying vec2 vAt;
          varying float vShare;
          void main() {
            if (vShare < 0.03) discard;
            float core = 1.0 - smoothstep(0.0, 1.2, length(vAt));
            gl_FragColor = vec4(uLight * uPower * vShare * (0.5 + 0.5 * core), 1.0);
          }`,
      }),
    )

    // Warm light on the floor around the box.
    const pool = new Mesh(
      new PlaneGeometry(5, 5).rotateX(-Math.PI / 2),
      new ShaderMaterial({
        // Light on the paper takes the colour of the paper. The 1.6 makes up for what the tint takes
        // away, so the pool is about as bright on the green sheet as it was on the bone one.
        uniforms: { uLight: { value: new Color(sceneTheme.lidLight).multiply(new Color(sceneTheme.paperBounce)).multiplyScalar(1.6) }, uPower: { value: 0 } },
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

    // Dust in the light, rising out of the box. Drawn from the start (it gives
    // off nothing before the pop), so its shader is not built on the pop.
    const seeds = new Float32Array(MOTES * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
    const dust = new BufferGeometry()
    dust.setAttribute('position', new BufferAttribute(new Float32Array(MOTES * 3), 3))
    dust.setAttribute('aSeed', new BufferAttribute(seeds, 4))
    const motes = new Points(
      dust,
      new ShaderMaterial({
        uniforms: { uLight: { value: new Color(sceneTheme.lidLight) }, uAge: { value: -1 }, uSize: { value: 40 } },
        vertexShader: /* glsl */ `
          attribute vec4 aSeed;
          uniform float uAge;
          uniform float uSize;
          varying float vGlow;
          void main() {
            float t = uAge - aSeed.w * 1.4;
            float life = clamp(t / (1.6 + 1.6 * aSeed.z), 0.0, 1.0);
            vec3 p = vec3((aSeed.x - 0.5) * ${(BODY.w * 0.8).toFixed(3)}, ${(BODY.h - LIGHT_DEPTH).toFixed(3)}, (aSeed.y - 0.5) * ${(BODY.w * 0.8).toFixed(3)});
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
    motes.visible = !p.startOpen

    for (const mesh of [light, pool, motes]) mesh.layers.set(NO_SHADOW_LAYER)
    return { card, body, lid, light, pool, motes }
    // Built once; the colour is applied below.
  }, [])

  useEffect(() => void parts.card.color.set(p.color), [parts, p.color])
  useEffect(
    () => () => {
      parts.card.dispose()
      for (const mesh of [parts.body, parts.lid, parts.light, parts.pool, parts.motes]) {
        mesh.geometry.dispose()
        if (mesh.material !== parts.card) mesh.material.dispose()
      }
    },
    [parts],
  )

  // A screen that joins after the reveal still hears that it happened.
  useEffect(() => {
    if (!calls.current.startOpen) return
    calls.current.onOpen()
    calls.current.onLightsUp()
    calls.current.onSettled()
  }, [])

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
    // Read once, on mount.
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
        s.speed = 12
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
      if (after > 6) parts.motes.visible = false
      parts.motes.material.uniforms.uAge.value = after
      parts.motes.material.uniforms.uSize.value = size.height * 0.085
    }

    // What comes out of the box waits inside it, too small to see, until the lid goes.
    if (slot.current) {
      slot.current.position.y = s.popped ? BODY.h - LIGHT_DEPTH : BODY.h * 0.4
      slot.current.scale.setScalar(s.popped ? 1 : 0.01)
    }

    const surge = s.since >= 0 && !s.popped ? s.since / RATTLE_SECONDS : 0
    s.leak += (Math.max(p.drive.leak, surge) - s.leak) * (1 - Math.exp(-dt * 6))
    const flicker = 1 + 0.04 * Math.sin(s.since * 11.3) + 0.03 * Math.sin(s.since * 6.1 + 1)

    hinge.current.rotation.x = -(s.angle + rattle)
    hinge.current.position.y = SEAM_Y + LID.gap + Math.abs(rattle) * 0.6
    parts.light.material.uniforms.uPower.value = (s.leak * s.leak * 6 + s.flood * FLOOD) * flicker
    parts.light.material.uniforms.uBand.value = 1 - s.flood
    parts.pool.material.uniforms.uPower.value = (0.1 * s.leak + 0.5 * s.flood) * flicker
    if (lamp.current) {
      // Down in the box until the lid goes, so it cannot light the paper from above;
      // then it rises into the opening and lights the inside of the lid.
      lamp.current.position.y = BODY.h - 0.3 + 0.5 * s.flood
      lamp.current.intensity = 3.2 * s.flood * flicker
    }
  })

  return (
    <>
      <primitive object={parts.body} />
      <group ref={hinge} position={[0, SEAM_Y + LID.gap, -LID.w / 2]}>
        <primitive object={parts.lid} />
      </group>
      <primitive object={parts.light} />
      <primitive object={parts.pool} />
      <primitive object={parts.motes} />
      <pointLight ref={lamp} color={sceneTheme.lidLight} intensity={0} distance={5} decay={2} />
      <group ref={slot} position={[0, BODY.h * 0.4, 0]} scale={0.01}>
        {typeof p.children === 'function' ? p.children(opened) : p.children}
      </group>
    </>
  )
}
