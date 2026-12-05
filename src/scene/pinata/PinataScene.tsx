import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type JSX, type ReactNode } from 'react'
import { Matrix4, Vector3, type Group, type Material } from 'three'
import type { LookId, Role } from '../../../shared/protocol'
import { mulberry32 } from '../../../shared/rng'
import { PINATA_HP, clamp01, clampUnit } from '../../../shared/rules'
import { sfx } from '../../audio/sfx'
import { roomEvents, type RoomEvent } from '../../net/events'
import { getQualityTier } from '../quality'
import { FLOOR_Y, NO_SHADOW_LAYER, Stage } from '../Stage'
import { CrackField } from './cracks'
import { createFringe, createTassels } from './fringe'
import { attachInput } from './input'
import { LIFT, createMotion, stepMotion, stepTassels, strike } from './motion'
import { ATTACH, createBody, createFloorShadow, createRope, createStarUniforms } from './star'
import { SwingTrail } from './trail'

/** Where the camera looks: a little under the star, so the floor and its shadow stay in the frame. */
const CAMERA_TARGET: [number, number, number] = [0, 1.25, 0]
/** Height of the centre of the star at rest. */
const STAR_Y = 1.42
/** Rope from the pivot (out of the frame) to the knot on the star. */
const ROPE_LENGTH = 2
const PIVOT_Y = STAR_Y + ATTACH + ROPE_LENGTH
/** `onRope` is called at most this often. */
const ROPE_INTERVAL_MS = 1000 / 30
/** Largest camera shake on a hit, in CSS px. */
const SHAKE_PX = 2
/** Darkness of the pool of shadow under the star. */
const SHADOW_OPACITY = 0.5

/** Your own stick is bone, the other person's is brass (spec 7.6). */
const OWN_TRAIL = '#EFEAE0'
const THEIR_TRAIL = '#D9B878'

const scratch = new Vector3()
const scratchMatrix = new Matrix4()

type Props = {
  role: Role
  look: LookId
  interactive: boolean
  /** The recipient swung; `hit` is the local verdict, the server has the last word. */
  onSwing(s: { hit: boolean; power: number }): void
  /** The giver moved the rope; both axes in [-1, 1]. Throttled to 30 Hz. */
  onRope(x: number, y: number): void
  onBurstDone(): void
}

/**
 * The piñata on its evening set: a seven-point star on a jute rope. The giver
 * drags to move the rope, the recipient swipes to swing a stick at it, and
 * everyone watches it crack as the room reports the hits.
 *
 * The lights go down while it is `interactive`. `look` is accepted for the
 * page's sake; the star has one look for now. `children` are drawn inside the
 * stage (the lab puts its stats there).
 */
export function PinataScene(p: Props & { children?: ReactNode }): JSX.Element {
  return (
    <Stage set="evening" dim={p.interactive ? 1 : 0} cameraTarget={CAMERA_TARGET}>
      <Pinata {...p} />
      {p.children}
    </Stage>
  )
}

function Pinata(p: Props) {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)

  const props = useRef(p)
  props.current = p
  const view = useRef({ camera, width: size.width, height: size.height })
  view.current = { camera, width: size.width, height: size.height }

  const swing = useRef<Group>(null)
  const hook = useRef<Group>(null)
  const star = useRef<Group>(null)

  // Everything that is built once: geometry, materials, the crack map, the trail.
  const parts = useMemo(() => {
    const cracks = new CrackField(getQualityTier() === 'high' ? 512 : 256)
    const uniforms = createStarUniforms(cracks.texture)
    const body = createBody(uniforms)
    const fringe = createFringe(uniforms)
    const tassels = createTassels(uniforms)
    // Long enough that its upper end never comes into the frame.
    const rope = createRope(ROPE_LENGTH + 4)
    const shadow = createFloorShadow(SHADOW_OPACITY)
    const trail = new SwingTrail()
    // The Stage's ground shadow is a sharp print of plain geometry near the
    // floor. The star hangs high and half of it is shaped in the vertex
    // shader, so it brings its own soft shadow instead.
    for (const mesh of [body, fringe, tassels, rope, shadow, trail.mesh]) mesh.layers.set(NO_SHADOW_LAYER)
    return { cracks, uniforms, body, fringe, tassels, rope, shadow, trail }
  }, [])

  useEffect(
    () => () => {
      parts.cracks.dispose()
      parts.trail.dispose()
      for (const mesh of [parts.body, parts.fringe, parts.tassels, parts.rope, parts.shadow]) {
        mesh.geometry.dispose()
        ;(mesh.material as Material).dispose()
      }
    },
    [parts],
  )

  const motion = useMemo(createMotion, [])
  // What is not motion: light, the after-effects of a hit, and bookkeeping.
  const state = useMemo(
    () => ({
      /** total / PINATA_HP, and the light inside easing after it. */
      damage: 0,
      leak: 0,
      flash: 0,
      flutter: 0,
      shake: 0,
      shaking: false,
      centre: new Vector3(0, STAR_Y, 0),
      before: new Vector3(0, STAR_Y, 0),
      velocity: new Vector3(),
      /** The local player's last swing, for the direction of the blow. */
      swungAt: -1e9,
      swungX: 1,
      swungY: 0,
      ropeSentAt: 0,
      ropeDirty: false,
      /** Set when the room says the star has burst. Task 9 starts from here. */
      burstSeed: null as number | null,
    }),
    [],
  )

  // What the room says happened.
  useEffect(() => {
    /** Somebody else's swing, shown as a brass arc around the star. */
    const theirArc = (side: number, hit: boolean) => {
      const { camera: cam, width, height } = view.current
      scratch.copy(state.centre).project(cam)
      const cx = (scratch.x * 0.5 + 0.5) * width
      const cy = (0.5 - scratch.y * 0.5) * height
      scratch.copy(state.centre).setY(state.centre.y + 0.4).project(cam)
      const radius = Math.abs((0.5 - scratch.y * 0.5) * height - cy)
      parts.trail.arc(cx, cy, radius, side, hit, performance.now(), THEIR_TRAIL)
    }

    const onEvent = (e: RoomEvent) => {
      const now = performance.now()
      const mine = props.current.role === 'recipient' && now - state.swungAt < 1500

      if (e.t === 'rope') {
        // The giver already sees their own hand; everyone else follows it.
        if (props.current.role !== 'giver') {
          motion.target.x = clampUnit(e.x)
          motion.target.y = clampUnit(e.y)
        }
      } else if (e.t === 'hit') {
        // Whatever the seed decides is the same on every screen.
        const rnd = mulberry32(e.crackSeed ^ 0x9e3779b9)
        const side = mine ? Math.sign(state.swungX) || 1 : rnd() < 0.5 ? -1 : 1
        const force = 0.6 + 0.2 * Math.min(3, Math.max(1, e.damage))

        parts.cracks.add(e.crackSeed, e.damage)
        strike(motion, side, force, rnd() * 2 - 1)
        state.damage = clamp01(e.total / PINATA_HP)
        state.flash = 1
        state.flutter = 1
        state.shake = 1

        sfx.play('whack', { gain: 0.6 + 0.2 * force })
        sfx.play('crack')
        if (!mine) theirArc(side, true)
      } else if (e.t === 'miss') {
        sfx.play('whoosh')
        // The air of the stick going by.
        state.flutter = Math.max(state.flutter, 0.35)
        if (mine) {
          parts.trail.nudge(state.swungX, state.swungY, now)
          motion.side.vel += Math.sign(state.swungX) * 0.08
        } else {
          theirArc(Math.random() < 0.5 ? -1 : 1, false)
        }
      } else if (e.t === 'burst') {
        // Task 9 takes over from here: the shards, the sweets, the slow motion.
        // Until it exists the star stays whole and the burst is over at once.
        state.burstSeed = e.seed
        props.current.onBurstDone()
      }
    }

    return roomEvents.on(onEvent)
  }, [parts, motion, state])

  // Fingers.
  useEffect(() => {
    const el = gl.domElement
    const detach = attachInput(el, {
      who: () => props.current,
      view: () => view.current,
      rope: motion.target,
      onRope: () => {
        state.ropeDirty = true
      },
      star: state.centre,
      onSwipeStart: (x, y) => {
        parts.trail.begin(OWN_TRAIL)
        parts.trail.push(x, y, performance.now())
      },
      onSwipeMove: (x, y) => parts.trail.push(x, y, performance.now()),
      onSwing: (s) => {
        state.swungAt = performance.now()
        state.swungX = s.dir[0]
        state.swungY = s.dir[1]
        props.current.onSwing({ hit: s.hit, power: s.power })
      },
    })
    return () => {
      detach()
      el.style.transform = ''
    }
  }, [gl, parts, motion, state])

  useFrame((_, delta) => {
    if (!swing.current || !hook.current || !star.current) return
    const dt = Math.min(delta, 1 / 30)
    if (dt <= 0) return
    const now = performance.now()
    const u = parts.uniforms

    // The giver's hand goes out at 30 Hz, and once more when it stops.
    if (state.ropeDirty && now - state.ropeSentAt >= ROPE_INTERVAL_MS) {
      state.ropeDirty = false
      state.ropeSentAt = now
      props.current.onRope(motion.target.x, motion.target.y)
    }

    stepMotion(motion, dt)
    const t = motion.time

    const length = ROPE_LENGTH - motion.lift
    swing.current.rotation.set(motion.depth.angle, 0, motion.side.angle)
    parts.rope.position.y = -length
    hook.current.position.y = -length
    hook.current.rotation.set(motion.nod.x, motion.twist.x, motion.rock.x)
    const q = motion.squash.x
    star.current.scale.set(1 - q, 1 + q * 0.7, 1 - q * 0.3)
    swing.current.updateMatrixWorld(true)
    const world = star.current.matrixWorld

    // How fast the star moves through the air, seen from the star: the fringe leans against it.
    state.before.copy(state.centre)
    state.centre.setFromMatrixPosition(world)
    state.velocity.lerp(scratch.copy(state.centre).sub(state.before).divideScalar(dt), 0.35)
    u.uInertia.value
      .copy(state.velocity)
      .transformDirection(scratchMatrix.copy(world).invert())
      .multiplyScalar(-Math.min(0.9, state.velocity.length() * 0.45))

    stepTassels(motion, world.elements, dt, u.uHang.value)
    u.uStar.value.copy(world)

    // The shadow stays under the star, a little towards the camera and away from the key light,
    // and thins as the star is lifted.
    parts.shadow.position.set(state.centre.x + 0.22, FLOOR_Y + 0.004, state.centre.z + 0.3)
    parts.shadow.material.uniforms.uOpacity.value = SHADOW_OPACITY * (1 - (0.25 * motion.lift) / LIFT)

    // Light: it follows the damage, flares on each hit and flickers like a flame.
    state.leak += (state.damage - state.leak) * (1 - Math.exp(-dt * 5))
    state.flash *= Math.exp(-dt * 7)
    state.flutter *= Math.exp(-dt * 3.2)
    const flicker = 1 + 0.05 * Math.sin(t * 13.1) + 0.04 * Math.sin(t * 7.3 + 1)
    u.uLeak.value = (state.leak + state.flash * (0.25 + 0.5 * state.damage)) * flicker
    u.uDamage.value = state.damage
    u.uTime.value = t
    u.uWind.value = motion.wind
    u.uFlutter.value = state.flutter
    parts.cracks.update(dt)

    // A knock on the camera, two pixels at most. Moving the canvas leaves the Stage's framing alone.
    state.shake *= Math.exp(-dt * 16)
    if (state.shake > 0.02) {
      const x = SHAKE_PX * state.shake * Math.sin(t * 90)
      const y = SHAKE_PX * state.shake * Math.cos(t * 71)
      gl.domElement.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`
      state.shaking = true
    } else if (state.shaking) {
      gl.domElement.style.transform = ''
      state.shaking = false
    }

    parts.trail.update(now, view.current.width, view.current.height)
  })

  return (
    <>
      <group ref={swing} position={[0, PIVOT_Y, 0]}>
        <primitive object={parts.rope} />
        <group ref={hook} rotation-order="ZXY">
          <group ref={star} position={[0, -ATTACH, 0]}>
            <primitive object={parts.body} />
            <primitive object={parts.fringe} />
          </group>
        </group>
      </group>
      {/* These place themselves in world space. */}
      <primitive object={parts.tassels} />
      <primitive object={parts.shadow} scale={[2.3, 1, 1.5]} />
      <primitive object={parts.trail.mesh} />
    </>
  )
}
