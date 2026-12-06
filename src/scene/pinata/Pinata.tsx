import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { Matrix4, Vector3, type Group } from 'three'
import type { LookId, Role } from '../../../shared/protocol'
import { hashString, mulberry32 } from '../../../shared/rng'
import { PINATA_HP, clamp01, clampUnit } from '../../../shared/rules'
import { sfx } from '../../audio/sfx'
import { roomEvents, type RoomEvent } from '../../net/events'
import { Polaroid } from '../Polaroid'
import { getQualityTier } from '../quality'
import { playSlowMo, resetTimeScale, timeScale, type SlowMoKey } from '../slowmo'
import { FLOOR_Y } from '../Stage'
import { Burst, type BurstHandle } from './BurstField'
import { FIXED_STEP } from './burstSim'
import { crackOrigin, mapToBall } from './cracks'
import { attachInput } from './input'
import { launchPiece, layPiece, stepPieces, writePieces } from './pieces'
import { LIFT, createMotion, stepMotion, stepTassels, strike } from './motion'
import { ROPE_LENGTH, SHADOW_OPACITY, createPinataParts, disposePinataParts } from './parts'
import { LOOKS } from '../../looks'
import { ATTACH, BALL, CONE_DIRS, CORE_R, PIECES, POINTS } from './star'

/**
 * Where the camera should look while the piñata is on: a little under the
 * star, so the floor and its shadow stay in the frame. For the Stage's
 * `cameraTarget`.
 */
export const PINATA_CAMERA_TARGET: [number, number, number] = [0, 1.25, 0]
/** Height of the centre of the star at rest. */
const STAR_Y = 1.42
const PIVOT_Y = STAR_Y + ATTACH + ROPE_LENGTH
/** `onRope` is called at most this often. */
const ROPE_INTERVAL_MS = 1000 / 30
/** Largest camera shake on a hit, in CSS px; the break itself kicks a little harder. */
const SHAKE_PX = 2
const SHAKE_BREAK_PX = 4

/** From this share of the damage on, one cone has come off and lies on the floor. */
export const CONE_FALLS_AT = 0.8
/**
 * Real seconds between the room's word that the star has burst and the
 * break: the star shudders, draws in, and light pushes out through its
 * splits. Every screen waits the same time. Not with reduced motion.
 */
export const BUILD_UP = 0.42
/**
 * The slow motion of the break: time drops to a tenth a little faster than
 * the Stage's `BURST_SLOWMO`, holds there (the letterbox says 0.1×) and
 * comes back at the same moment.
 */
const BREAK_SLOWMO: readonly SlowMoKey[] = [
  { at: 0, scale: 1 },
  { at: 90, scale: 0.1 },
  { at: 2520, scale: 0.1 },
  { at: 3120, scale: 1 },
]

/** Your own stick is bone, the other person's is brass (spec 7.6). */
const OWN_TRAIL = '#EFEAE0'
const THEIR_TRAIL = '#D9B878'

/** Camera distance scale the owner of the Stage holds from the burst on: the slow push-in. */
export const BURST_DOLLY = 0.82
/** Real seconds from the burst until the polaroid starts to fall: just as time comes back. */
const POLAROID_AT = 2.75
const POLAROID_AT_QUICK = 0.5
/** How far the empty rope is hauled up out of the frame, and how fast, in scene time. */
const HOIST = 3.2
const HOIST_RATE = 1.2

/** Where the pieces of the burst start: the centre of the star at rest, wherever it has swung to. */
const BURST_ORIGIN = [0, STAR_Y, 0] as const

const scratch = new Vector3()
const scratchMatrix = new Matrix4()
const NOWHERE = new Matrix4().makeScale(0, 0, 0)
const hangNow: [number, number, number] = [0, -1, 0]
const ballAt: [number, number, number] = [0, 0, 1]

export type PinataProps = {
  role: Role
  look: LookId
  interactive: boolean
  /** The recipient swung; `hit` is the local verdict, the server has the last word. */
  onSwing(s: { hit: boolean; power: number }): void
  /** The giver moved the rope; both axes in [-1, 1]. Throttled to 30 Hz. */
  onRope(x: number, y: number): void
  /** The polaroid has landed (or, with no `gift`, the burst has played out). */
  onBurstDone(): void
  /** What the star holds. Without it the burst plays and nothing lands. */
  gift?: { photoUrl: string; message: string; from: string; note?: string }
  /**
   * Slow motion began (true) or ended (false). The owner of the Stage pushes
   * the camera in to `BURST_DOLLY` when it begins and holds it there for the
   * reveal. It begins at the break, `BUILD_UP` seconds after the room's
   * `burst`. Not called with reduced motion.
   */
  onSlowMo?(active: boolean): void
  /**
   * The polaroid starts to fall: move the camera to `target` and `dolly`
   * (the Stage's `cameraTarget` and `dolly`), which hold the print and the
   * note inside the free band where they land. Ease there, unless `snap` is
   * set (reduced motion): then cut to the target at once. Not called without
   * a `gift`.
   */
  onRevealCamera?(view: { target: [number, number, number]; dolly: number; snap: boolean }): void
  /** The polaroid is about to touch down: bring the lights back up (Stage `dim` to 0). */
  onRevealLights?(): void
  /** Overrides the `prefers-reduced-motion` setting of the device (the lab's `?rm=1`). */
  reducedMotion?: boolean
  /**
   * For a screen that joins late: the damage the star has already taken
   * (0..`hp`) and in how many hits. Read once, when the piñata mounts.
   * The star then starts cracked and lit to match. The cracks are made up
   * from `giftId`, the same on every rejoin, but not the ones the others saw.
   */
  initialDamage?: number
  initialHits?: number
  giftId?: string
  /**
   * The damage at which the room bursts the star (`room.pinata.hp`). The
   * cracks, the light and the wear follow the damage as a share of this.
   * `PINATA_HP` when it is not given.
   */
  hp?: number
}

/**
 * The piñata: a seven-point star on a jute rope, and everything that happens
 * to it. The giver drags to move the rope, the recipient swipes to swing a
 * stick at it, everyone watches it crack as the room reports the hits, and at
 * the burst it comes apart (the cones as whole pieces, the ball as scraps,
 * sweets and confetti) and the polaroid comes down.
 *
 * This is content for a `<Stage>` that somebody else owns: it draws inside
 * the Canvas and never touches the Stage's props. It asks for what it needs
 * through callbacks: aim the camera at `PINATA_CAMERA_TARGET`, push in to
 * `BURST_DOLLY` on `onSlowMo(true)`, move it to the gift on
 * `onRevealCamera(view)`, bring the lights up on `onRevealLights()`. It can be mounted and unmounted while the Canvas lives.
 *
 * The cones are always the seven posadas colours; `look` colours the ball
 * between them (and its pieces in the burst). It is read once, at mount.
 */
export function Pinata(p: PinataProps): JSX.Element {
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
  const burst = useRef<BurstHandle>(null)
  /** Breaks the star; set by the effect that listens to the room, called by the frame loop when the build-up is over. */
  const breakRef = useRef<(seed: number) => void>(() => undefined)
  /** whole: the star hangs. burst: it has given way. fall: the polaroid is coming down. lit: the lights are back up. */
  const [phase, setPhase] = useState<'whole' | 'burst' | 'fall' | 'lit'>('whole')

  const look = LOOKS[p.look]
  // Everything that is built once: geometry, materials, the crack map, the trail.
  const parts = useMemo(
    () => createPinataParts(getQualityTier(), look, p.giftId ?? '', p.initialDamage ?? 0, p.initialHits ?? 0, p.hp ?? PINATA_HP),
    // The look and the initial damage are read once: a gift keeps its look, and from then on the room's hits are the truth.
    [],
  )
  useEffect(() => () => disposePinataParts(parts), [parts])

  const motion = useMemo(createMotion, [])
  /** The cone that comes off before the end: the gift's own, the same on every screen and every rejoin. */
  const weakCone = useMemo(() => hashString(p.giftId ?? '') % POINTS, [])
  const pieces = useMemo(
    () => ({ rig: parts.rig, matrices: parts.uniforms.uPiece.value, hang: parts.uniforms.uHang.value }),
    [parts],
  )
  // What is not motion: light, the after-effects of a hit, and bookkeeping.
  const state = useMemo(
    () => ({
      /** total / hp, and the light inside easing after it. */
      damage: clamp01((p.initialDamage ?? 0) / (p.hp ?? PINATA_HP)),
      leak: leakFor(clamp01((p.initialDamage ?? 0) / (p.hp ?? PINATA_HP))),
      flash: 0,
      flutter: 0,
      shake: 0,
      shakePx: SHAKE_PX,
      shaking: false,
      /** Scene time the loose cone's flight is still owed, before the burst. */
      owed: 0,
      /** The room has said the star bursts; the build-up is running. */
      charging: false,
      /** `performance.now()` when the room said so: the build-up is timed by the clock, not by frames. */
      chargedAt: 0,
      pendingSeed: 0,
      /** The star has come apart. */
      broken: false,
      centre: new Vector3(0, STAR_Y, 0),
      before: new Vector3(0, STAR_Y, 0),
      velocity: new Vector3(),
      /** The local player's last swing, for the direction of the blow. */
      swungAt: -1e9,
      swungX: 1,
      swungY: 0,
      ropeSentAt: 0,
      ropeDirty: false,
      /** Set when the room says the star has burst. */
      burstSeed: null as number | null,
      /** Real seconds since the burst, and what has happened since. */
      burstAge: 0,
      quick: false,
      /** Unmounted: nothing is reported any more. */
      gone: false,
      falling: false,
      revealed: false,
      done: false,
      /** How far the empty rope has been hauled up. */
      hoist: 0,
    }),
    [],
  )

  // A star that is already badly broken when this screen joins has lost its cone already.
  useEffect(() => {
    motion.wear = state.damage
    motion.crook = weakCone % 2 ? 1 : -1
    if (state.damage >= CONE_FALLS_AT && !parts.rig.loose[weakCone]) {
      // Where it would have fallen: clear of where the gift will land (see `clearOf`).
      if (CONE_DIRS[weakCone].x > -1e-6) layPiece(parts.rig, weakCone, 1.08, 0.4, -0.5)
      else layPiece(parts.rig, weakCone, -0.8, -0.85, Math.PI + 0.6)
    }
  }, [parts, motion, state, weakCone])

  // What the room says happened.
  useEffect(() => {
    /** The star comes apart, now. */
    const breakNow = (seed: number) => {
      if (state.burstSeed !== null) return
      state.burstSeed = seed
      state.charging = false
      state.broken = true
      // The cones go from where the star hangs at rest, the same on every
      // screen; the flash covers the little it had swung away from there.
      // The ball is gone in the same frame its scraps appear.
      burst.current?.fire(seed)
      parts.uniforms.uPiece.value[BALL].copy(NOWHERE)
      // The ball's own fringe is not drawn any more (its strips are the last in the mesh).
      parts.fringe.count = parts.fringe.userData.coneStrips as number
      parts.uniforms.uInertia.value.set(0, 0, 0)
      parts.shadow.visible = false
      state.flutter = 1.5
      state.flash = 0
      state.shake = 1
      state.shakePx = state.quick ? 0 : SHAKE_BREAK_PX
      // With a build-up the sound of the break was put on the clock when the room spoke.
      if (state.quick) {
        sfx.play('burst')
        sfx.play('shimmer')
      }

      if (!state.quick) {
        props.current.onSlowMo?.(true)
        // Not if this piñata is gone by then, or the room has moved on.
        void playSlowMo(BREAK_SLOWMO).then(() => {
          if (!state.gone) props.current.onSlowMo?.(false)
        })
      }
    }
    breakRef.current = breakNow

    /** The weak cone comes off and falls. */
    const dropCone = (side: number) => {
      if (!star.current || parts.rig.loose[weakCone]) return
      const dir = CONE_DIRS[weakCone]
      const hang = parts.uniforms.uHang.value[weakCone]
      hangNow[0] = hang.x
      hangNow[1] = hang.y
      hangNow[2] = hang.z
      launchPiece(
        parts.rig,
        weakCone,
        star.current.matrixWorld.elements,
        // Away from where the gift will land: out to the right, or back on the left (see `clearOf`).
        {
          vel: dir.x > -1e-6 ? [1.4, 0.5 + 0.5 * Math.max(0, dir.y), 0.5] : [-0.6, 0.5 + 0.5 * Math.max(0, dir.y), -1.5],
          axis: [-dir.y, dir.x, 0.5],
          rate: 3.4 * side,
        },
        hangNow,
      )
      state.owed = 0
    }

    /** Somebody else's swing, shown as a brass arc around the star. */
    const theirArc = (side: number, hit: boolean) => {
      const { camera: cam, width, height } = view.current
      parts.trail.arcAround(state.centre, 0.4, cam, width, height, side, hit, performance.now(), THEIR_TRAIL)
    }

    /** The device, or the page, asks for reduced motion: nothing shakes. Asked each time, as the setting can change. */
    const still = () => props.current.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches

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
        // Every screen draws the same numbers in the same order, used or not.
        const rnd = mulberry32(e.crackSeed ^ 0x9e3779b9)
        const drawnSide = rnd() < 0.5 ? -1 : 1
        const spin = rnd() * 2 - 1
        const side = mine ? Math.sign(state.swungX) || 1 : drawnSide
        const blow = Math.min(3, Math.max(1, e.damage))
        const force = 0.6 + 0.2 * blow
        const wear = clamp01(e.total / (props.current.hp ?? PINATA_HP))
        const last = wear >= 1

        parts.cracks.add(e.crackSeed, e.damage, false, wear)
        motion.wear = wear
        strike(motion, side, force, spin)
        state.damage = wear
        state.flash = 1
        state.flutter = 0.7 + 0.2 * blow
        // A light tap hardly moves the picture; a full blow takes the two pixels. With reduced motion it stays still.
        state.shake = 1
        state.shakePx = still() ? 0 : SHAKE_PX * (0.25 + 0.25 * blow)

        // Where the stick landed: a spark there, and scraps of crepe knocked off.
        if (star.current) {
          const [mx, my] = crackOrigin(e.crackSeed)
          const [bx, by, bz] = mapToBall(mx, my)
          ballAt[0] = bx
          ballAt[1] = by
          ballAt[2] = bz
          scratch.set(bx, by, bz).multiplyScalar(CORE_R * 1.08).applyMatrix4(star.current.matrixWorld)
          parts.hitFx.hit(e.crackSeed, e.damage, ballAt, side, state.centre, scratch, parts.core, wear)
        }
        if (wear >= CONE_FALLS_AT && !last) dropCone(side)

        sfx.play('whack', { gain: 0.6 + 0.2 * force })
        // The shell answers louder and lower the more broken it is.
        if (blow >= 3 || wear >= 0.6) sfx.play('splinter', { gain: 0.55 + 0.45 * wear })
        else sfx.play('crack')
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
        if (state.burstSeed !== null || state.charging || !star.current) return
        setPhase('burst')
        state.quick = still()
        if (state.quick) {
          breakNow(e.seed)
        } else {
          // The moment before: the frame loop runs the build-up and then breaks the star.
          state.charging = true
          state.chargedAt = now
          state.pendingSeed = e.seed
          // The pieces are worked out and sent to the card now, and the sound of the break is
          // put on the audio clock, so the frame of the break itself has next to nothing to do.
          burst.current?.prepare(e.seed)
          sfx.play('inhale')
          sfx.play('burst', { delay: BUILD_UP })
          sfx.play('shimmer', { delay: BUILD_UP })
        }
      }
    }

    const off = roomEvents.on(onEvent)
    state.gone = false
    return () => {
      state.gone = true
      off()
      resetTimeScale()
    }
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

  const revealLights = () => {
    if (state.revealed) return
    state.revealed = true
    setPhase('lit')
    props.current.onRevealLights?.()
  }
  const burstDone = () => {
    if (state.done) return
    state.done = true
    props.current.onBurstDone()
  }

  useFrame((_, delta) => {
    if (!swing.current || !hook.current || !star.current) return
    const real = Math.min(delta, 1 / 30)
    if (real <= 0) return
    // Scene time: it slows to a tenth while the star bursts.
    const dt = real * timeScale.value
    const now = performance.now()
    const u = parts.uniforms

    // The giver's hand goes out at 30 Hz, and once more when it stops.
    if (state.ropeDirty && now - state.ropeSentAt >= ROPE_INTERVAL_MS) {
      state.ropeDirty = false
      state.ropeSentAt = now
      props.current.onRope(motion.target.x, motion.target.y)
    }

    // In the build-up the rope goes taut: the star is drawn to where it hangs at rest, which is where it will break.
    if (state.charging) {
      const hold = Math.exp(-real * 9)
      motion.target.x *= hold
      motion.target.y *= hold
      motion.side.angle *= hold
      motion.side.vel *= hold
      motion.depth.angle *= hold
      motion.depth.vel *= hold
      motion.lift *= hold
    }
    stepMotion(motion, dt)
    const t = motion.time

    // After the burst: the polaroid, the lights, and the empty rope going up out of the picture.
    if (state.burstSeed !== null) {
      state.burstAge += real
      state.hoist += (HOIST - state.hoist) * (1 - Math.exp(-dt * HOIST_RATE))
      const fallAt = state.quick ? POLAROID_AT_QUICK : POLAROID_AT
      if (!state.falling && state.burstAge >= fallAt) {
        state.falling = true
        setPhase('fall')
      }
      // With nothing to land, the beats still come, when the polaroid's would have.
      if (!props.current.gift) {
        const fall = state.quick ? 0.9 : 2.6
        if (!state.revealed && state.burstAge >= fallAt + fall - 0.45) revealLights()
        if (!state.done && state.burstAge >= fallAt + fall + 0.55) burstDone()
      }
    }

    // The moment before the break: the star shudders harder and harder, draws in, and the light gathers.
    let charge = 0
    const charged = state.charging ? (now - state.chargedAt) / 1000 : 0
    if (state.charging) charge = Math.min(1, charged / BUILD_UP)
    const shudder = charge * charge * 0.07

    const length = ROPE_LENGTH - motion.lift
    swing.current.rotation.set(motion.depth.angle, 0, motion.side.angle)
    parts.rope.position.y = -length + state.hoist
    hook.current.position.y = -length
    hook.current.rotation.set(
      motion.nod.x + shudder * Math.sin(now * 0.31),
      motion.twist.x + shudder * 0.6 * Math.sin(now * 0.23 + 1),
      motion.rock.x + shudder * Math.sin(now * 0.27 + 2),
    )
    const q = motion.squash.x
    const draw = 1 - 0.07 * charge * charge
    star.current.scale.set((1 - q) * draw, (1 + q * 0.7) * draw, (1 - q * 0.3) * draw)
    swing.current.updateMatrixWorld(true)
    const world = star.current.matrixWorld
    const rig = parts.rig

    // Every part still on the star goes where the star is; a cone that has come off has its own way.
    if (!state.broken) {
      const placed = u.uPiece.value
      for (let i = 0; i < PIECES; i++) if (i === BALL || !rig.loose[i]) placed[i].copy(world)
      if (rig.awake > 0) {
        state.owed += dt
        while (state.owed >= FIXED_STEP) {
          stepPieces(rig)
          state.owed -= FIXED_STEP
        }
      }
      writePieces(rig, rig.awake > 0 ? state.owed / FIXED_STEP : 1, placed, u.uHang.value)
    }
    for (let i = 0; i < POINTS; i++) {
      const pool = parts.coneShadows[i]
      if (!rig.loose[i]) continue
      // The pool under a loose cone darkens as it comes down to the floor.
      const height = rig.pos[i * 3 + 1] - FLOOR_Y
      const near = clamp01(1 - (height - 0.1) / 0.9)
      pool.visible = near > 0.01
      pool.position.set(rig.pos[i * 3] + 0.05, FLOOR_Y + 0.003, rig.pos[i * 3 + 2] + 0.07)
      pool.material.uniforms.uOpacity.value = 0.46 * near * near
    }

    // How fast the star moves through the air, seen from the star: the fringe leans against it.
    state.before.copy(state.centre)
    state.centre.setFromMatrixPosition(world)
    state.velocity.lerp(scratch.copy(state.centre).sub(state.before).divideScalar(dt), 0.35)
    if (!state.broken) {
      u.uInertia.value
        .copy(state.velocity)
        .transformDirection(scratchMatrix.copy(world).invert())
        .multiplyScalar(-Math.min(0.9, state.velocity.length() * 0.45))
      stepTassels(motion, world.elements, dt, u.uHang.value, rig.loose)
    }
    parts.hitFx.update(dt, real, t * 2.5)

    // The shadow stays under the star, a little towards the camera and away from the key light,
    // and thins as the star is lifted.
    parts.shadow.position.set(state.centre.x + 0.22, FLOOR_Y + 0.004, state.centre.z + 0.3)
    parts.shadow.material.uniforms.uOpacity.value = SHADOW_OPACITY * (1 - (0.25 * motion.lift) / LIFT)

    // Light: it follows the damage, flares on each hit and flickers like a flame.
    // Once the star has come apart the light is out; what is left on the cones' torn ends dies like an ember.
    const lit = state.broken ? 0 : leakFor(state.damage)
    state.leak += (lit - state.leak) * (1 - Math.exp(-dt * (state.broken ? 9 : 5)))
    state.flash *= Math.exp(-dt * 7)
    state.flutter *= Math.exp(-dt * 3.2)
    const flicker = 1 + 0.05 * Math.sin(t * 13.1) + 0.04 * Math.sin(t * 7.3 + 1)
    // In the build-up the splits go white-hot.
    u.uLeak.value = (state.leak + state.flash * (0.25 + 0.5 * state.damage) + 2.6 * charge * charge) * flicker
    u.uDamage.value = state.damage
    u.uTime.value = t
    u.uWind.value = motion.wind
    u.uFlutter.value = state.flutter
    parts.cracks.update(dt)

    if (state.charging) {
      burst.current?.charge(charge, state.centre, now * 0.004)
      if (charged >= BUILD_UP) breakRef.current(state.pendingSeed)
    }

    // A knock on the camera: two pixels at most in any direction for a blow,
    // a little more for the break, and a tremble in the build-up. Moving the
    // canvas by a few pixels leaves the Stage's framing alone. With reduced
    // motion `shakePx` is 0 and there is no build-up: nothing moves.
    state.shake *= Math.exp(-real * 16)
    const tremble = state.shake + 0.35 * charge * charge
    const reach = (state.charging ? SHAKE_PX : state.shakePx) * Math.SQRT1_2 * tremble
    if (tremble > 0.02 && reach > 0) {
      const x = reach * Math.sin(now * 0.09)
      const y = reach * Math.cos(now * 0.071)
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
      {parts.coneShadows.map((pool, i) => (
        <primitive key={i} object={pool} />
      ))}
      {parts.hitFx.objects.map((object) => (
        <primitive key={object.name} object={object} />
      ))}
      <Burst ref={burst} origin={BURST_ORIGIN} reveal={phase === 'lit'} core={parts.core} pieces={pieces} />
      {p.gift && (
        <Polaroid
          {...p.gift}
          hold={phase === 'whole' || phase === 'burst'}
          quick={state.quick}
          framing={(v) => props.current.onRevealCamera?.({ ...v, snap: state.quick })}
          settling={revealLights}
          landed={burstDone}
        />
      )}
    </>
  )
}

/**
 * How bright the light inside shows for a share of damage: a glimmer in the
 * first cracks, plain by two fifths, glowing by four fifths.
 */
function leakFor(damage: number): number {
  return damage <= 0 ? 0 : 0.07 + 0.93 * damage ** 1.25
}
