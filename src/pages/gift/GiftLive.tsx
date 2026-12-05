import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import type { GiftPublic, Role, RoomState } from '../../../shared/protocol'
import { sfx } from '../../audio/sfx'
import { getGift } from '../../lib/api'
import { Stage } from '../../scene/Stage'
import { roomEvents } from '../../net/events'
import { CameraToggle } from '../../ui/CameraToggle'
import { HudBox } from '../../ui/HudBox'
import { HudPinata, type HudPinataHandle } from '../../ui/HudPinata'
import { Letterbox } from '../../ui/Letterbox'
import { Lobby } from '../../ui/Lobby'
import { Reveal } from '../../ui/Reveal'
import { GiftScene } from './GiftScene'
import { resetLive } from './liveStore'
import { Presence } from './Presence'
import { useCamera, useReactionClip } from './useCamera'
import type { RoomLine } from './useGiftRoom'
import { useBoxProgress, useGiverClip, usePinataProgress } from './useProgress'
import { useStageDriver } from './useStageDriver'

/** If the room says "reveal" and the burst never reached this screen, play it anyway after this long. */
const MISSED_BURST_MS = 1200
/** If the scene never reports that the gift has landed, the page stops waiting after this long. */
const REVEAL_GIVE_UP_MS = 14_000

// The page is in English whatever the device speaks, so its dates are too.
const clock = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const day = (iso: string | undefined) => {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null
}

/**
 * A gift, from the waiting room to the print in the light. One Stage for the
 * whole visit; the room's phase and the scene's beats decide what stands on
 * it, how it is lit, and which captions are printed over it.
 */
export function GiftLive(p: {
  line: RoomLine
  giverKey: string | undefined
  you: Role
  gift: GiftPublic
  room: RoomState
  online: boolean
}): JSX.Element {
  const { line, you, gift, room } = p
  // Decided once: we are here for the opening, or we came back to something already open.
  const [live] = useState(() => room.phase === 'lobby' || room.phase === 'together' || room.phase === 'open')
  const [joined] = useState(room)
  const stage = useStageDriver({ mode: gift.mode, phase: room.phase, live })
  const { beats, calls, opening, revealing } = stage

  const partnerRole = you === 'giver' ? 'recipient' : you === 'recipient' ? 'giver' : null
  const me = you === 'giver' ? gift.from : gift.to
  const partner = you === 'giver' ? gift.to : gift.from
  const partnerOnline = partnerRole ? room.seats[partnerRole] : false
  const missing = room.paused ? (!room.seats.giver ? gift.from : gift.to) : undefined

  // Frames, grips and the peel count live in their own store; it starts and ends empty with the visit.
  useLayoutEffect(() => {
    resetLive()
    return resetLive
  }, [])

  const camera = useCamera(line, partnerRole)
  const clip = useReactionClip({
    enabled: live && you === 'recipient',
    video: camera.video,
    opening: room.phase === 'open' || revealing,
    lit: beats.lit,
  })
  const giverClip = useGiverClip(gift.id, p.giverKey, you === 'giver' && (!live || beats.done))
  const pinata = usePinataProgress(room)
  const box = useBoxProgress(room, you)
  const hud = useRef<HudPinataHandle>(null)
  const [muted, setMuted] = useState(() => sfx.muted())

  // The page takes the colour of the canvas border, and the tab says whose gift it is.
  useEffect(() => {
    const background = document.body.style.background
    const title = document.title
    document.body.style.background = 'var(--stage-edge, #DDD6C8)'
    document.title = `A gift for ${gift.to} · Unwrap Together`
    return () => {
      document.body.style.background = background
      document.title = title
    }
  }, [gift.to])

  // The chime: the other one has just come in.
  const wasOnline = useRef(partnerOnline)
  useEffect(() => {
    if (partnerOnline && !wasOnline.current) sfx.play('join')
    wasOnline.current = partnerOnline
  }, [partnerOnline])

  // The climax starts for the page when the room says so, with or without slow motion.
  useEffect(() => roomEvents.on((e) => e.t === 'burst' && calls.climax()), [calls])

  // The room is at the reveal but the burst never came (a reconnect at the wrong moment): play it now.
  const burstMissed = revealing && gift.mode === 'pinata' && !beats.climax
  useEffect(() => {
    if (!burstMissed) return
    const timer = setTimeout(() => roomEvents.emit({ t: 'burst', seed: room.pinata.burstSeed }), MISSED_BURST_MS)
    return () => clearTimeout(timer)
  }, [burstMissed, room.pinata.burstSeed])

  // The captions must come back even if the scene never says the gift has landed.
  const waitingToLand = revealing && !beats.done
  useEffect(() => {
    if (!waitingToLand) return
    // Only time on screen counts: a hidden tab draws nothing, and plays the reveal when it is looked at.
    let seen = 0
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') seen += 500
      if (seen >= REVEAL_GIVE_UP_MS) calls.done()
    }, 500)
    return () => clearInterval(timer)
  }, [waitingToLand, calls])

  // Tell the room once the reveal has played out here.
  const landed = live && beats.done
  useEffect(() => {
    if (landed) line.send({ t: 'revealed' })
  }, [landed, line])

  const [openedAt, setOpenedAt] = useState<string>()
  useEffect(() => {
    if (beats.lit) setOpenedAt((at) => at ?? clock(new Date()))
  }, [beats.lit])

  // On a revisit soon after the opening the room may still hold the gift as it was wrapped: ask the record for the date.
  const [openedOn, setOpenedOn] = useState(gift.openedAt)
  useEffect(() => {
    if (live || gift.openedAt) return
    let here = true
    getGift(gift.id).then((g) => here && setOpenedOn(g.openedAt), () => undefined)
    return () => {
      here = false
    }
  }, [live, gift.id, gift.openedAt])

  const onRope = useCallback((x: number, y: number) => hud.current?.rope(x, y), [])
  const { pulled, peeledMore } = box
  const onPull = useCallback(
    (amount: number) => {
      line.send({ t: 'pull', amount })
      pulled(amount)
    },
    [line, pulled],
  )
  const onPeel = useCallback(
    (tiles: number[]) => {
      line.send({ t: 'peel', tiles })
      peeledMore(tiles)
    },
    [line, peeledMore],
  )

  const dark = stage.set === 'evening' || stage.dim > 0.5
  const inFilm = beats.climax && !beats.lit
  const hudPhase = room.phase === 'together' ? 'together' : 'open'
  const gauge = gift.mode === 'box' && opening && room.phase === 'together' && you !== 'spectator' && !room.paused
  const caption = live
    ? `Opened together${openedAt ? ` · ${openedAt}` : ''}`
    : day(openedOn) ? `Opened on ${day(openedOn)}` : 'Opened together'

  return (
    <main className={`ut ut-gift${dark ? ' ut-on-dark' : ''}${room.paused ? ' ut-paused' : ''}`}>
      <Stage set={stage.set} dim={stage.dim} dolly={stage.dolly} cameraTarget={stage.aim} cameraEase={stage.ease}>
        <GiftScene
          gift={gift}
          role={you}
          live={live}
          phase={room.phase}
          paused={room.paused}
          joined={joined}
          peeled={room.peeled}
          line={line}
          beats={calls}
          onRope={onRope}
          onPull={onPull}
          onPeel={onPeel}
        />
      </Stage>
      <div className={stage.curtain ? 'ut-curtain ut-down' : 'ut-curtain'} aria-hidden="true" />

      <div className="ut-gift-ui">
        <header className={inFilm ? 'ut-gift-top ut-off' : 'ut-gift-top'}>
          <div className="ut-gift-bar">
            <h1 className="ut-slate">For {gift.to}, from {gift.from}</h1>
            <div className="ut-gift-tools">
              {!p.online && <span className="ut-mono" role="status">Reconnecting…</span>}
              {live && you !== 'spectator' && <CameraToggle on={camera.on} denied={camera.denied} onChange={camera.toggle} />}
              <button
                type="button"
                className="ut-cam ut-mono"
                role="switch"
                aria-checked={!muted}
                onClick={() => {
                  sfx.setMuted(!muted)
                  setMuted(!muted)
                }}
              >
                Sound<span className="ut-cam-state" aria-hidden="true">{muted ? 'Off' : 'On'}</span>
              </button>
            </div>
          </div>
          {you === 'spectator' ? (
            <p className="ut-watching ut-mono">You are watching · {gift.from} and {gift.to} {live ? 'are opening it' : 'opened it'}</p>
          ) : !live && !partnerOnline ? null : (
            <Presence
              you={{ name: me, role: you }}
              partner={{ name: partner, role: partnerRole!, online: partnerOnline, isElf: room.bot && partnerRole === 'giver' }}
              gauge={gauge}
            />
          )}
        </header>

        <div className="ut-grow" />

        {live && room.phase === 'lobby' && (
          <Lobby
            role={you}
            partner={partner}
            from={gift.from}
            to={gift.to}
            recipientLink={`${location.origin}/g/${gift.id}`}
            roomCode={`${gift.id.slice(0, 3)}-${gift.id.slice(3, 6)}`.toUpperCase()}
            cameraOn={camera.on}
          />
        )}

        {(opening || (revealing && !beats.lit)) && (
          <div className={inFilm || revealing ? 'ut-hud-wrap ut-off' : 'ut-hud-wrap'}>
            {gift.mode === 'pinata' ? (
              <HudPinata ref={hud} role={you} phase={hudPhase} waitingFor={missing} from={gift.from} to={gift.to} {...pinata} />
            ) : (
              <HudBox role={you} phase={hudPhase} waitingFor={missing} from={gift.from} to={gift.to} />
            )}
          </div>
        )}

        {(!live || beats.done) && (
          <Reveal
            role={you}
            from={gift.from}
            to={gift.to}
            giftId={gift.id}
            caption={caption}
            note={live && gift.mode === 'box' ? gift.note : undefined}
            onReact={(emoji) => line.send({ t: 'react', emoji })}
            consent={clip.frames ? { frames: clip.frames, onDone: (outcome) => outcome === 'deleted' && clip.discard() } : undefined}
            clip={giverClip}
          />
        )}
      </div>

      <Letterbox on={inFilm} slow={beats.slow} />
    </main>
  )
}
