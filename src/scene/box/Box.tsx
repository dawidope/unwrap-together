import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type JSX, type ReactNode } from 'react'
import { Matrix4, Plane, Ray, Vector3, type Group } from 'three'
import type { LookId, Role } from '../../../shared/protocol'
import { PEEL_REVEAL_RATIO, TILE_COUNT, TILE_GRID, clamp01 } from '../../../shared/rules'
import { sfx } from '../../audio/sfx'
import { roomEvents, type RoomEvent } from '../../net/events'
import { NO_SHADOW_LAYER } from '../GroundShadow'
import { getQualityTier } from '../quality'
import { sceneTheme } from '../theme'
import { attachInput, pointerRay } from './input'
import { BOX_YAW, FACES, HULL, facePoint, hitPaper, type PaperHit } from './layout'
import { Lid, type LidDrive } from './Lid'
import { createPaper } from './peelMaterial'
import { Ribbon, createRibbon } from './Ribbon'
import { createRings } from './rings'
import { createTearing } from './tearing'
import { tilesAlongStroke } from './tiles'

/** The part of the room's phase the box cares about. */
export type BoxPhase = 'together' | 'open' | 'reveal'

export type BoxProps = {
  role: Role
  look: LookId
  /** The opening is live: fingers count. */
  interactive: boolean
  /** Where the room is. `together`: the ribbon is tied. `open`: it is off, the paper can be peeled. `reveal`: the lid pops. */
  phase?: BoxPhase
  /** Tiles that were already off when this screen joined. Read once, on mount. */
  peeled?: readonly number[]
  /** Both roles, about ten times a second while an end is held; 0 on release. */
  onPull(amount: number): void
  /** The recipient's new tiles, batched every 100 ms. */
  onPeel(tiles: number[]): void
  /** The lid has come to rest. */
  onRevealDone(): void
  /** The lid pops: the beat for the chime, the slow motion, hiding the HUD. */
  onLidOpen?(): void
  /** A moment later: the light from the box has had its time, the room lights should come back. */
  onLightsUp?(): void
  /** What comes out of the box. Mounted when the lid pops, at the centre of the opening, facing the camera. */
  reveal?: ReactNode
}

/** A finger takes the tiles whose centres are within this many tiles of it. */
const PEEL_RADIUS = 1.05
const SEND_MS = 100
/** A remote pull older than this counts as let go. */
const STALE_MS = 450
/** Pulling an end this far (world units) is a pull of 1. */
const PULL_REACH = 0.5
/** Hands pull in a plane this far in front of the knot, so the ribbon runs over the front of the box. */
const PLANE_AHEAD = 1
/** Where the other person's hand starts from, measured from the knot in that plane. */
const THEIR_REST = 0.86

const a3 = new Vector3()
const b3 = new Vector3()
const knot3 = new Vector3()
const forward = new Vector3()
const plane = new Plane()
const localRay = new Ray()
const inverse = new Matrix4()
const hit: PaperHit = { face: 0, u: 0, v: 0 }

/**
 * The wrapped box, to be drawn inside a `<Stage>`: ribbon, paper, lid and the
 * fingers on them. Frame it with `BOX_CAMERA_TARGET`. It reads `pull` and
 * `peel` from `roomEvents`; `phase` comes from the room state.
 */
export function Box(p: BoxProps): JSX.Element {
  // A different look is a different gift.
  return <BoxOfLook key={p.look} {...p} />
}

function BoxOfLook(p: BoxProps) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const props = useRef(p)
  props.current = p
  const view = useRef({ camera, width: size.width, height: size.height })
  view.current = { camera, width: size.width, height: size.height }
  const group = useRef<Group>(null)

  const look = sceneTheme.looks[p.look]
  const mounted = useRef<BoxPhase>(p.phase ?? 'together').current

  const parts = useMemo(() => {
    const paper = createPaper({ paper: look.paper, low: getQualityTier() === 'low' })
    const ribbon = createRibbon(look.ribbon)
    const rings = createRings()
    // The Stage's ground shadow is a print of plain geometry; the cardboard box casts it.
    for (const mesh of [paper.mesh, ribbon.mesh, rings.mesh]) mesh.layers.set(NO_SHADOW_LAYER)

    ribbon.mesh.visible = mounted === 'together'
    if (mounted === 'reveal') for (let id = 0; id < TILE_COUNT; id++) paper.strip(id)
    else for (const id of props.current.peeled ?? []) paper.strip(id)
    return { paper, ribbon, rings, tearing: createTearing(paper) }
  }, [look, mounted])

  useEffect(
    () => () => {
      parts.paper.dispose()
      parts.ribbon.dispose()
      parts.rings.dispose()
      sfx.loop('rustle', false)
    },
    [parts],
  )

  // Every shader is built before the first finger lands, not on the first rip.
  useEffect(() => {
    gl.compile(scene, camera)
  }, [gl, scene, camera, parts])

  const drive = useMemo<LidDrive>(() => ({ leak: 0, open: mounted === 'reveal' }), [mounted])
  const state = useMemo(
    () => ({
      phase: mounted,
      /** The paper's clock, in seconds. */
      time: 0,
      seam: 0,
      // The ribbon.
      grabbed: false,
      grabReach: 0,
      own: 0,
      hand: new Vector3(),
      pullSentAt: 0,
      their: [
        { amount: 0, at: -1e9, shown: 0 },
        { amount: 0, at: -1e9, shown: 0 },
      ],
      // The paper.
      stroking: false,
      face: -1,
      u: 0,
      v: 0,
      dirX: 0.5,
      dirY: 0.86,
      peelSentAt: 0,
      /** Until when the other person's ring shows on the paper. */
      theirRingUntil: 0,
    }),
    [mounted],
  )

  /** Which tail a role holds: the giver the left one, the recipient the right one. */
  const tailOf = (role: Role) => (role === 'giver' ? 0 : role === 'recipient' ? 1 : -1)

  /** The plane hands pull in, and the point of it straight in front of the knot (left in `knot3`). */
  const pullPlane = () => {
    const g = group.current!
    g.updateWorldMatrix(true, false)
    view.current.camera.getWorldDirection(forward)
    g.localToWorld(knot3.set(0, HULL.h, 0)).addScaledVector(forward, -PLANE_AHEAD)
    return plane.setFromNormalAndCoplanarPoint(forward, knot3)
  }

  // What the room says happened.
  useEffect(() => {
    const onEvent = (e: RoomEvent) => {
      const now = performance.now()
      if (e.t === 'pull') {
        const tail = tailOf(e.role)
        if (tail < 0 || tail === tailOf(props.current.role)) return
        state.their[tail].amount = clamp01(e.amount)
        state.their[tail].at = now
      } else if (e.t === 'peel' && state.phase !== 'together') {
        // Their hand is shown on the side of the box that faces this screen most.
        let facing = 0
        let shown = false
        parts.tearing.theirs(e.tiles, now, state.time, (face, x, y) => {
          const g = group.current
          if (!g) return
          const towards = a3.copy(FACES[face].n).transformDirection(g.matrixWorld).dot(view.current.camera.getWorldDirection(b3))
          if (towards >= facing) return
          facing = towards
          shown = true
          parts.rings.set(1, g.localToWorld(facePoint(face, x / TILE_GRID, y / TILE_GRID, a3)), 1)
        })
        if (shown) {
          state.theirRingUntil = now + 500
          sfx.play('rip', { gain: 0.7 })
        }
      }
    }
    return roomEvents.on(onEvent)
  }, [parts, state])

  // Fingers.
  useEffect(() => {
    /** The finger on the paper: tiles under it and along the way from where it was. */
    const stroke = (x: number, y: number) => {
      const g = group.current!
      g.updateWorldMatrix(true, false)
      localRay.copy(pointerRay(x, y, view.current)).applyMatrix4(inverse.copy(g.matrixWorld).invert())
      if (!hitPaper(localRay, hit)) {
        state.face = -1
        parts.rings.hide(0)
        return
      }
      const same = state.face === hit.face
      if (same) {
        const dx = (hit.u - state.u) * TILE_GRID
        const dy = (hit.v - state.v) * TILE_GRID
        if (Math.hypot(dx, dy) > 0.02) {
          state.dirX = dx
          state.dirY = dy
        }
      }
      const path: [number, number][] = same ? [[state.u, state.v], [hit.u, hit.v]] : [[hit.u, hit.v]]
      const tiles = tilesAlongStroke(hit.face, path, PEEL_RADIUS)
      parts.tearing.tear(tiles, hit.u * TILE_GRID, hit.v * TILE_GRID, state.dirX, state.dirY, state.time, true)
      state.face = hit.face
      state.u = hit.u
      state.v = hit.v
      parts.rings.set(0, g.localToWorld(facePoint(hit.face, hit.u, hit.v, a3)), 1)
    }

    /** The finger on the ribbon: how far it has pulled its end away from the knot. */
    const drag = (x: number, y: number, first: boolean) => {
      if (!pointerRay(x, y, view.current).intersectPlane(pullPlane(), a3)) return false
      const reach = a3.distanceTo(knot3)
      if (first) state.grabReach = reach
      const pull = (reach - state.grabReach) / PULL_REACH
      state.own = clamp01(pull)
      // Past the mark the ribbon gives no more: the finger goes on, the end stays.
      const give = pull <= 1 ? Math.max(pull, -0.6) : 1 + 0.12 * (1 - Math.exp(-(pull - 1) * 3))
      state.hand.copy(a3).sub(knot3).setLength(Math.max(0.2, state.grabReach + give * PULL_REACH)).add(knot3)
      return true
    }

    return attachInput(gl.domElement, {
      down(x, y) {
        const { role, interactive } = props.current
        if (!interactive || !group.current) return false
        const tail = tailOf(role)
        if (state.phase === 'together' && tail >= 0) {
          // Near enough to your own end of the ribbon?
          const { width, height } = view.current
          group.current.updateWorldMatrix(true, false)
          group.current.localToWorld(parts.ribbon.end(tail, a3)).project(view.current.camera)
          const reach = Math.min(130, Math.max(64, height * 0.12))
          if (Math.hypot((a3.x * 0.5 + 0.5) * width - x, (0.5 - a3.y * 0.5) * height - y) > reach) return false
          if (!drag(x, y, true)) return false
          state.grabbed = true
          return true
        }
        if (state.phase === 'open' && role === 'recipient') {
          state.stroking = true
          state.face = -1
          sfx.loop('rustle', true)
          stroke(x, y)
          return true
        }
        return false
      },
      move(x, y) {
        if (state.grabbed) drag(x, y, false)
        else if (state.stroking) stroke(x, y)
      },
      up() {
        if (state.grabbed) {
          state.grabbed = false
          state.own = 0
          parts.ribbon.drop(tailOf(props.current.role))
          props.current.onPull(0)
        }
        if (state.stroking) {
          state.stroking = false
          sfx.loop('rustle', false)
          parts.rings.hide(0)
        }
      },
    })
  }, [gl, parts, state])

  useFrame((_, delta) => {
    const g = group.current
    const dt = Math.min(delta, 1 / 30)
    if (!g || dt <= 0) return
    const now = performance.now()
    const { paper, ribbon, rings } = parts
    const { role, interactive } = props.current
    const s = state
    s.time += dt

    // The room moves on.
    const phase = props.current.phase ?? 'together'
    if (phase !== s.phase) {
      if (s.phase === 'together') {
        ribbon.release()
        sfx.play('zip')
        s.grabbed = false
        s.own = 0
      }
      if (phase === 'reveal') {
        // What paper is left is blown off as the lid goes.
        parts.tearing.blowOff(s.time)
        drive.open = true
        s.stroking = false
        sfx.loop('rustle', false)
      }
      s.phase = phase
    }

    let seam = 0
    const mine = tailOf(role)
    if (s.phase === 'together') {
      pullPlane()
      let tension = 0
      let theirs = -1
      for (let tail = 0; tail < 2; tail++) {
        if (tail === mine) {
          if (s.grabbed) {
            g.worldToLocal(a3.copy(s.hand))
            ribbon.hold(tail, a3.x, a3.y, a3.z)
          }
          tension += s.own
          continue
        }
        // The other hand, smoothed over the gaps between its messages.
        const their = s.their[tail]
        const want = now - their.at < STALE_MS ? their.amount : 0
        their.shown += (want - their.shown) * (1 - Math.exp(-dt * 12))
        tension += their.shown
        if (their.shown > 0.015) {
          const side = tail === 0 ? -0.5 : 0.5
          a3.setFromMatrixColumn(view.current.camera.matrixWorld, 0).multiplyScalar(side)
          b3.setFromMatrixColumn(view.current.camera.matrixWorld, 1).multiplyScalar(-0.866)
          a3.add(b3).multiplyScalar(THEIR_REST + their.shown * PULL_REACH).add(knot3)
          g.worldToLocal(a3)
          ribbon.hold(tail, a3.x, a3.y, a3.z)
          if (theirs < 0 || their.shown > s.their[theirs].shown) theirs = tail
        } else {
          ribbon.drop(tail)
        }
      }
      ribbon.tension = tension / 2
      seam = 1.6 * ribbon.tension

      if (s.grabbed && now - s.pullSentAt >= SEND_MS) {
        s.pullSentAt = now
        props.current.onPull(s.own)
      }

      // Your end of the ribbon wears your ring; theirs shows once they pull.
      if (mine >= 0 && interactive) {
        if (s.grabbed) rings.set(0, s.hand, 1)
        else rings.set(0, g.localToWorld(ribbon.end(mine, a3)), 0.55)
      } else rings.hide(0)
      if (theirs >= 0) rings.set(1, g.localToWorld(ribbon.end(theirs, a3)), 1)
      else rings.hide(1)
    } else {
      // Light under the lid is the progress bar.
      const done = clamp01(paper.peeled / TILE_COUNT / PEEL_REVEAL_RATIO)
      drive.leak = s.phase === 'open' ? 0.25 + 0.6 * done * done : 0
      seam = s.phase === 'open' ? 0.3 + 1.1 * done : 0
      if (!s.stroking) rings.hide(0)
      if (now > s.theirRingUntil) rings.hide(1)
    }

    const { pending } = parts.tearing
    if (pending.length && now - s.peelSentAt >= SEND_MS) {
      s.peelSentAt = now
      props.current.onPeel(pending.slice())
      pending.length = 0
      sfx.play('rip')
    }

    s.seam += (seam - s.seam) * (1 - Math.exp(-dt * 8))
    paper.uniforms.uSeam.value = s.seam
    paper.uniforms.uTime.value = s.time
    ribbon.update(dt)
    rings.update(dt, view.current.width, view.current.height)
  })

  return (
    <>
      <group ref={group} rotation-y={BOX_YAW}>
        <Lid
          drive={drive}
          color={p.look === 'kraft-ink' ? '#E6DFD1' : '#B48D5E'}
          startOpen={mounted === 'reveal'}
          onOpen={() => {
            sfx.play('chime')
            props.current.onLidOpen?.()
          }}
          onLightsUp={() => props.current.onLightsUp?.()}
          onSettled={() => props.current.onRevealDone()}
        >
          <group rotation-y={-BOX_YAW}>{p.reveal}</group>
        </Lid>
        <primitive object={parts.paper.mesh} />
        <Ribbon rig={parts.ribbon} />
      </group>
      <primitive object={parts.rings.mesh} />
    </>
  )
}
