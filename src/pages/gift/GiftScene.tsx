import { useThree } from '@react-three/fiber'
import { memo, useEffect, type JSX } from 'react'
import type { GiftPublic, Phase, Role, RoomState, TailPoint } from '../../../shared/protocol'
import { Box } from '../../scene/box/Box'
import { Pinata } from '../../scene/pinata/Pinata'
import { Polaroid } from '../../scene/Polaroid'
import { Turntable } from '../../scene/Turntable'
import { markActed } from './liveStore'
import type { RoomLine } from './useGiftRoom'
import type { BeatCalls } from './useStageDriver'

const nothing = () => undefined
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The print out of the box is a little smaller than the one that falls from the star: it has to stand in the opening. */
const BOX_PRINT_SCALE = 0.8
/** The print comes to rest this far above the light in the box, so the light does not wash out the words. */
const BOX_PRINT_LIFT = 0.3
/** Where the camera looks once the lid is off: between the box and the top of the print above it. */
const BOX_REVEAL_Y = 1.25

export interface GiftSceneProps {
  gift: GiftPublic
  role: Role
  /** False on a revisit: the gift is already open, only the print is shown. */
  live: boolean
  phase: Phase
  paused: boolean
  /** The line to the room is up. While it is down nothing a finger does could reach the room. */
  online: boolean
  /** The room as it was when this screen joined: damage so far. */
  joined: RoomState
  /** Tiles the room says are off the box, kept up to date. */
  peeled: readonly number[]
  line: RoomLine
  beats: BeatCalls
  /** The giver's own hand on the rope, for the HUD. */
  onRope(x: number, y: number): void
  onPull(amount: number, p?: TailPoint): void
  onPeel(tiles: number[]): void
}

/**
 * What stands on the page's Stage: the star, the box, or on a revisit just
 * the print. It turns the scene's callbacks into words for the room and into
 * beats for the stage driver; the scene parts listen to the room themselves.
 */
export const GiftScene = memo(function GiftScene(p: GiftSceneProps): JSX.Element {
  const { gift, line, beats } = p
  const inside = { photoUrl: gift.photoUrl, message: gift.message, from: gift.from, note: gift.note }
  // Fingers count only for the two who hold a seat, only while the opening runs, and only while the room can hear them.
  const seated = p.role !== 'spectator' && !p.paused && p.online

  if (!p.live) {
    // A revisit: the print is simply there, at rest, and so is the camera.
    return <Polaroid {...inside} rest landed={nothing} framing={(view) => beats.revealCamera({ ...view, snap: true })} />
  }

  if (gift.mode === 'pinata') {
    return (
      <Pinata
        role={p.role}
        look={gift.look}
        interactive={seated && p.phase === 'open'}
        onSwing={(s) => {
          line.send({ t: 'swing', hit: s.hit, power: s.power })
          markActed('swing')
        }}
        onRope={(x, y) => {
          line.send({ t: 'rope', x, y })
          p.onRope(x, y)
        }}
        gift={inside}
        onSlowMo={beats.slowMo}
        onRevealCamera={beats.revealCamera}
        onRevealLights={beats.lightsUp}
        onBurstDone={beats.done}
        initialDamage={p.joined.pinata.damage}
        initialHits={p.joined.pinata.hits}
        hp={p.joined.pinata.hp}
        giftId={gift.id}
      />
    )
  }

  return (
    <Turntable turning={p.phase === 'lobby'}>
      <Box
        role={p.role}
        look={gift.look}
        interactive={seated && (p.phase === 'together' || p.phase === 'open')}
        phase={p.phase === 'lobby' || p.phase === 'together' ? 'together' : p.phase === 'open' ? 'open' : 'reveal'}
        peeled={p.peeled}
        onPull={p.onPull}
        onPeel={p.onPeel}
        onResend={(tiles) => line.send({ t: 'peel', tiles })}
        onLidOpen={() => beats.climax()}
        onLightsUp={beats.lightsUp}
        onRevealDone={nothing}
        reveal={(opened) => <BoxPrint opened={opened} inside={inside} beats={beats} />}
      />
    </Turntable>
  )
})

/** The print that comes up out of the box when the lid pops; the camera steps back to take in both. */
function BoxPrint(p: {
  opened: boolean
  inside: { photoUrl: string; message: string; from: string; note?: string }
  beats: BeatCalls
}): JSX.Element {
  const size = useThree((s) => s.size)
  const tall = size.height > size.width
  const { opened, beats } = p
  useEffect(() => {
    // A wide picture has less height to spare, so the camera stands further back.
    if (opened) beats.revealCamera({ target: [0, BOX_REVEAL_Y, 0], dolly: tall ? 1.04 : 1.22, snap: reducedMotion() })
  }, [opened, beats, tall])
  return (
    <group scale={BOX_PRINT_SCALE} position-y={BOX_PRINT_LIFT}>
      <Polaroid {...p.inside} rise hold={!p.opened} quick={p.opened && reducedMotion()} landed={p.beats.done} />
    </group>
  )
}
