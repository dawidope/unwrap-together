import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type JSX } from 'react'
import { Color, Matrix4, Ray, Vector3, type Group } from 'three'
import type { LookId, Role, TailPoint } from '../../../shared/protocol'
import { PEEL_REVEAL_RATIO, TILE_COUNT, TILE_GRID, clamp01 } from '../../../shared/rules'
import { sfx } from '../../audio/sfx'
import { roomEvents, type RoomEvent } from '../../net/events'
import { NO_SHADOW_LAYER } from '../GroundShadow'
import { getQualityTier } from '../quality'
import { sceneTheme } from '../theme'
import { BowAnchor } from './BowAnchor'
import { createHands } from './hands'
import { attachInput, pointerRay } from './input'
import { BOX_YAW, FACES, facePoint, hitPaper, type PaperHit } from './layout'
import { Lid, type LidDrive, type Reveal } from './Lid'
import { createPaper } from './peelMaterial'
import { KNOT_Y, Ribbon, createRibbon } from './Ribbon'
import { createRings } from './rings'
import { createTearing } from './tearing'
import { missingTiles, tilesAlongStroke } from './tiles'

/** The part of the room's phase the box cares about. */
export type BoxPhase = 'together' | 'open' | 'reveal'

export type BoxProps = {
  role: Role
  look: LookId
  /** The opening is live: fingers count. */
  interactive: boolean
  /** Where the room is. `together`: the ribbon is tied. `open`: it is off, the paper can be peeled. `reveal`: the lid pops. */
  phase?: BoxPhase
  /**
   * Tiles the room says are off. On mount they are simply gone; when the list
   * changes later (a reconnect, a tab that slept), those still on come off.
   */
  peeled?: readonly number[]
  /**
   * Both roles, 25 times a second while an end is held, with where that end is in the box's own space
   * (for the room to pass on, so the other screen shows this hand where it is); 0 and no position on release.
   */
  onPull(amount: number, p?: TailPoint): void
  /** The recipient's new tiles, batched every 100 ms. */
  onPeel(tiles: number[]): void
  /**
   * Tiles already counted by `onPeel` that the room has not got (they were torn while the line was
   * down, or the room was paused): to be sent to the room again, and counted nowhere else.
   */
  onResend?(tiles: number[]): void
  /** The lid has come to rest. Fires at once if the box is mounted in `reveal`. */
  onRevealDone(): void
  /** The lid pops: the beat for the chime, the slow motion, hiding the HUD. */
  onLidOpen?(): void
  /** A moment later: the light from the box has had its time, the room lights should come back. */
  onLightsUp?(): void
  /**
   * What comes out of the box, or a function of whether the lid has popped.
   * It is mounted from the start, hidden inside the closed box, so nothing is
   * compiled or uploaded on the pop. Its origin is the middle of the sheet of
   * light inside the box, its axes are the world's; what is below y = 0 is hidden.
   */
  reveal?: Reveal
}

/** A finger takes the tiles whose centres are within this many tiles of it. */
const PEEL_RADIUS = 1.05
const SEND_MS = 100

const a3 = new Vector3()
const b3 = new Vector3()
const localRay = new Ray()
const inverse = new Matrix4()
const hit: PaperHit = { face: 0, u: 0, v: 0 }

/** The cardboard under the paper: kraft, unless the paper itself is about that colour. */
function cardboard(paper: string): string {
  const { kraft, bone } = sceneTheme.cardboard
  const a = new Color(paper)
  const b = new Color(kraft)
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) < 0.2 ? bone : kraft
}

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
    const low = getQualityTier() === 'low'
    const paper = createPaper({ look, low })
    const ribbon = createRibbon(look, low)
    const rings = createRings()
    // The Stage's ground shadow is a print of plain geometry; the cardboard box casts it.
    for (const mesh of [paper.mesh, ribbon.mesh, rings.mesh]) mesh.layers.set(NO_SHADOW_LAYER)

    ribbon.mesh.visible = mounted === 'together'
    if (mounted === 'reveal') for (let id = 0; id < TILE_COUNT; id++) paper.strip(id)
    else for (const id of props.current.peeled ?? []) paper.strip(id)
    return { paper, ribbon, rings, tearing: createTearing(paper), hands: createHands(ribbon, rings) }
  }, [look, mounted])

  // The lab drives the box through this (development builds only).
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const host = window as unknown as { __box?: unknown }
    const handle = { parts, group: () => group.current, view: () => view.current, role: () => props.current.role, THREE: { Vector3 } }
    host.__box = handle
    return () => {
      if (host.__box === handle) delete host.__box
    }
  }, [parts])

  useEffect(
    () => () => {
      parts.paper.dispose()
      parts.ribbon.dispose()
      parts.rings.dispose()
      sfx.loop('rustle', false)
    },
    [parts],
  )

  const drive = useMemo<LidDrive>(() => ({ leak: 0, open: mounted === 'reveal' }), [mounted])
  const state = useMemo(
    () => ({
      phase: mounted,
      /** The paper's clock, in seconds. */
      time: 0,
      seam: 0,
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

  /** Somebody else's tiles come off, and their ring shows where, on the side that faces this screen most. */
  const theirPeel = (tiles: number[]) => {
    const now = performance.now()
    let facing = 0
    parts.tearing.theirs(tiles, now, state.time, (face, x, y) => {
      const g = group.current
      if (!g) return
      const towards = a3.copy(FACES[face].n).transformDirection(g.matrixWorld).dot(view.current.camera.getWorldDirection(b3))
      if (towards >= facing) return
      facing = towards
      parts.rings.set(1, g.localToWorld(facePoint(face, x / TILE_GRID, y / TILE_GRID, a3)), 1)
      state.theirRingUntil = now + 500
    })
    if (facing < 0) sfx.play('rip', { gain: 0.7 })
  }

  // The room's list of peeled tiles is the truth: whatever it has and this screen has not, comes off.
  // And the other way round: a tile comes off here at once, so what the room missed (the line was
  // down, the room was paused) can never be torn again. The one who peels sends those once more.
  useEffect(() => {
    const room = p.peeled ?? []
    const behind = room.filter((id) => !parts.paper.isPeeled(id))
    if (behind.length) theirPeel(behind)
    if (p.role === 'recipient' && p.phase === 'open') {
      const lost = missingTiles(parts.paper.isPeeled, room)
      if (lost.length) props.current.onResend?.(lost)
    }
    // Only when the list itself changes: every state from the room, a welcome after a reconnect.
  }, [p.peeled, parts])

  // What the room says happened.
  useEffect(() => {
    const onEvent = (e: RoomEvent) => {
      if (e.t === 'pull') parts.hands.receive(e.role, e.amount, performance.now(), props.current.role, e.p)
      // The phase is read from the props: the frame loop's copy can be a frame behind.
      else if (e.t === 'peel' && (props.current.phase ?? 'together') !== 'together') theirPeel(e.tiles)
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

    return attachInput(gl.domElement, {
      down(x, y) {
        const { role, interactive } = props.current
        if (!interactive || !group.current) return false
        if (state.phase === 'together') return parts.hands.grab(x, y, role, group.current, view.current)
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
        if (parts.hands.grabbed) parts.hands.drag(x, y, group.current!, view.current)
        // A finger already on the paper stops tearing when the opening pauses or the line goes down.
        else if (state.stroking && props.current.interactive) stroke(x, y)
      },
      up() {
        if (parts.hands.letGo(props.current.role)) props.current.onPull(0)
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
    const { paper, ribbon, rings, tearing, hands } = parts
    const { role, interactive } = props.current
    const s = state
    s.time += dt

    // The room moves on.
    const phase = props.current.phase ?? 'together'
    if (phase !== s.phase) {
      if (s.phase === 'together') {
        ribbon.release()
        sfx.play('zip')
        hands.letGo(role)
      }
      if (phase === 'reveal') {
        // What paper is left is blown off as the lid goes.
        tearing.blowOff(s.time)
        drive.open = true
        s.stroking = false
        sfx.loop('rustle', false)
      }
      s.phase = phase
    }

    let seam = 0
    if (s.phase === 'together') {
      ribbon.tension = hands.update(dt, now, role, interactive, g, view.current, props.current.onPull)
      seam = 1.6 * ribbon.tension
    } else {
      // Light under the lid is the progress bar.
      const done = clamp01(paper.peeled / TILE_COUNT / PEEL_REVEAL_RATIO)
      drive.leak = s.phase === 'open' ? 0.25 + 0.6 * done * done : 0
      seam = s.phase === 'open' ? 0.3 + 1.1 * done : 0
      if (!s.stroking) rings.hide(0)
      if (now > s.theirRingUntil) rings.hide(1)
    }

    const { pending } = tearing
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

  const reveal = p.reveal
  return (
    <>
      <group ref={group} rotation-y={BOX_YAW}>
        <Lid
          drive={drive}
          color={cardboard(look.paper)}
          startOpen={mounted === 'reveal'}
          onOpen={() => {
            if (mounted !== 'reveal') sfx.play('chime')
            props.current.onLidOpen?.()
          }}
          onLightsUp={() => props.current.onLightsUp?.()}
          onSettled={() => props.current.onRevealDone()}
        >
          {(opened) => <group rotation-y={-BOX_YAW}>{typeof reveal === 'function' ? reveal(opened) : reveal}</group>}
        </Lid>
        <primitive object={parts.paper.mesh} />
        <Ribbon rig={parts.ribbon} />
        <BowAnchor position={[0, KNOT_Y, 0]} tied={() => state.phase === 'together'} />
      </group>
      <primitive object={parts.rings.mesh} />
    </>
  )
}
