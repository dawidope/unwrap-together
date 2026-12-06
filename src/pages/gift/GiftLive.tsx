import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import type { ClipState, GiftPublic, Role, RoomState, TailPoint } from '../../../shared/protocol'
import { sfx } from '../../audio/sfx'
import { getGift } from '../../lib/api'
import { Stage } from '../../scene/Stage'
import { roomEvents } from '../../net/events'
import { CameraNudge } from '../../ui/CameraNudge'
import { CameraToggle } from '../../ui/CameraToggle'
import { DemoBanner } from '../../ui/DemoBanner'
import { Hint } from '../../ui/Hint'
import { HudBox } from '../../ui/HudBox'
import { HudPinata, type HudPinataHandle } from '../../ui/HudPinata'
import { Letterbox } from '../../ui/Letterbox'
import { Lobby } from '../../ui/Lobby'
import { Reveal } from '../../ui/Reveal'
import { GiftScene } from './GiftScene'
import { LiveElf } from './LiveElf'
import { markActed, resetLive } from './liveStore'
import { Presence } from './Presence'
import { useCall } from './useCall'
import { useReactionClip } from './useCamera'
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

/** What the captions call the stand-in on the rope. Lower case: these names are used mid-sentence ("Waiting for the elf…"). */
const ELF = 'the elf'
/** How long the word about who has the elf's end stays up, in ms. */
const TOAST_MS = 3200

/**
 * What the two ends are called on this screen. A demo gift is "from The Elves, to You", which
 * reads wrong in every caption that says who does what, so a demo names the ends by what they are.
 */
function cast(gift: GiftPublic, room: RoomState, you: Role): { from: string; to: string } {
  if (!gift.demo) return { from: gift.from, to: gift.to }
  if (you === 'giver') return { from: 'You', to: 'the other screen' }
  const from = !room.bot && room.seats.giver ? 'your phone' : ELF
  return { from, to: you === 'recipient' ? 'You' : 'the guest' }
}

/** The giver's link of a demo gift, if `/demo` left its key on this device. */
function demoGiverLink(id: string): string | undefined {
  try {
    const key = sessionStorage.getItem(`ut.demoKey.${id}`)
    return key ? `${location.origin}/g/${id}?k=${encodeURIComponent(key)}` : undefined
  } catch {
    return undefined
  }
}

/**
 * A gift, from the waiting room to the print in the light. One Stage for the
 * whole visit; the room's phase and the scene's beats decide what stands on
 * it, how it is lit, and what the tag under it says.
 */
export function GiftLive(p: {
  line: RoomLine
  giverKey: string | undefined
  you: Role
  gift: GiftPublic
  room: RoomState
  online: boolean
  /** Walked in from `/demo` (`?demo=1`): on a demo gift, show the banner that hands the elf's end to a phone. */
  demoRun?: boolean
}): JSX.Element {
  const { line, you, gift, room } = p
  // Decided once: we are here for the opening, or we came back to something already open.
  const [live] = useState(() => room.phase === 'lobby' || room.phase === 'together' || room.phase === 'open')
  const [joined] = useState(room)
  const stage = useStageDriver({ mode: gift.mode, phase: room.phase, live })
  const { beats, calls, opening, revealing } = stage

  const partnerRole = you === 'giver' ? 'recipient' : you === 'recipient' ? 'giver' : null
  const demo = !!gift.demo
  const names = cast(gift, room, you)
  const elf = room.bot && partnerRole === 'giver'
  const me = you === 'giver' ? names.from : names.to
  // The presence line keeps the elves' own name; the captions call the one on the rope "the elf".
  const partner = you === 'giver' ? names.to : names.from === ELF ? gift.from : names.from
  const partnerOnline = partnerRole ? room.seats[partnerRole] : false
  const missing = room.paused ? (!room.seats.giver ? names.from : names.to) : undefined

  // Frames, grips and the peel count live in their own store; it starts and ends empty with the visit.
  useLayoutEffect(() => {
    resetLive()
    return resetLive
  }, [])

  // The call: only between the two seat holders, only while the gift is being opened live, never with the elf.
  const call = useCall({ line, you, partner: partnerRole, live, here: live && partnerOnline && !elf, online: p.online, demo: !!gift.demo })
  const clip = useReactionClip({
    enabled: live && you === 'recipient',
    video: call.video,
    opening: room.phase === 'open' || revealing,
    lit: beats.lit,
    width: call.reactionWidth,
  })
  // A demo's reaction never leaves the recipient's device, so there is no clip to ask for.
  const giverClip = useGiverClip(gift.id, p.giverKey, !demo && you === 'giver' && (!live || beats.done), room.clip === 'sent')

  // The room is told when the clip is on its way to the giver (or that the sending failed), and
  // nothing else about it; said again if the line dropped in between. That it has arrived, the
  // server tells the room itself, from the upload.
  const [sending, setSending] = useState<ClipState | null>(null)
  const roomClip = room.clip ?? 'none'
  useEffect(() => {
    if (sending === null || sending === 'sent' || roomClip === 'sent') return
    if (you !== 'recipient' || demo || !p.online || roomClip === sending) return
    line.send({ t: 'clip', state: sending })
  }, [sending, roomClip, you, demo, p.online, line])
  const pinata = usePinataProgress(room)
  const box = useBoxProgress(room, you)
  const hud = useRef<HudPinataHandle>(null)
  const [muted, setMuted] = useState(() => sfx.muted())

  // The page takes the colour of the canvas border, and the tab says whose gift it is.
  useEffect(() => {
    const background = document.body.style.background
    const title = document.title
    document.body.style.background = 'var(--stage-edge, #1F4A3A)'
    document.title = `A gift for ${gift.to} | Unwrap Together`
    return () => {
      document.body.style.background = background
      document.title = title
    }
  }, [gift.to])

  // The browser's own bar follows the sheet: darker while the lights are down.
  const lightsDown = stage.dim > 0.5
  useEffect(() => {
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
    const before = metas.map((m) => m.content)
    metas.forEach((m) => (m.content = lightsDown ? '#12291F' : '#1F4A3A'))
    return () => metas.forEach((m, i) => (m.content = before[i]))
  }, [lightsDown])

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

  // A demo: a person has the giver's end, or the elf does. Say so when it changes hands.
  const human = demo && !room.bot && room.seats.giver
  const [demoLink] = useState(() => (demo && p.demoRun && you === 'recipient' ? demoGiverLink(gift.id) : undefined))
  const [toast, setToast] = useState<string>()
  const wasHuman = useRef<boolean | null>(you === 'giver' ? null : human)
  useEffect(() => {
    if (!demo || !live || wasHuman.current === human) return
    const first = wasHuman.current === null
    wasHuman.current = human
    // The giver's own screen is told once, on arrival; the other one on every change of hands.
    if (first && !human) return
    setToast(human ? `You took the ${gift.mode === 'box' ? 'ribbon' : 'rope'} from the elf` : 'The elf is back')
  }, [demo, live, human, gift.mode])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(undefined), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])

  const onRope = useCallback((x: number, y: number) => hud.current?.rope(x, y), [])
  const { pulled, peeledMore } = box
  const onPull = useCallback(
    (amount: number, p?: TailPoint) => {
      line.send(p ? { t: 'pull', amount, p } : { t: 'pull', amount })
      pulled(amount)
      if (amount > 0) markActed('pull')
    },
    [line, pulled],
  )
  const onPeel = useCallback(
    (tiles: number[]) => {
      line.send({ t: 'peel', tiles })
      peeledMore(tiles)
      markActed('peel')
    },
    [line, peeledMore],
  )

  const inFilm = beats.climax && !beats.lit
  const hudPhase = room.phase === 'together' ? 'together' : 'open'
  const gauge = gift.mode === 'box' && opening && room.phase === 'together' && you !== 'spectator' && !room.paused
  // The banner is for the one the elf plays with, while there is still an end to take.
  // (With the box that is the ribbon; once it is off, the giver only watches.)
  const banner = demo && !!p.demoRun && you === 'recipient' && opening && !human &&
    (gift.mode === 'pinata' || room.phase === 'together')
  // One line for a first-timer whose hands have not found the gesture yet.
  const hint = you !== 'recipient' || !opening || room.paused
    ? null
    : gift.mode === 'pinata' ? (room.phase === 'open' ? 'swing' as const : null)
      : room.phase === 'together' ? 'pull' as const : 'peel' as const
  // The tag is up once the gift has come to rest; for the recipient whose reaction is being kept, from
  // the moment the gift is lit, with only the developing print on it.
  const settled = !live || beats.done
  const keeping = live && you === 'recipient' && beats.lit && (clip.pending || !!clip.frames)
  const caption = live
    ? `Opened together${openedAt ? ` at ${openedAt}` : ''}`
    : day(openedOn) ? `Opened on ${day(openedOn)}` : 'Opened together'

  return (
    <main className={`ut ut-gift${room.paused ? ' ut-paused' : ''}${banner ? ' ut-has-demob' : ''}${inFilm || revealing ? ' ut-still' : ''}`}>
      <Stage set={stage.set} dim={stage.dim} dolly={stage.dolly} cameraTarget={stage.aim} cameraEase={stage.ease}>
        <GiftScene
          gift={gift}
          role={you}
          live={live}
          phase={room.phase}
          paused={room.paused}
          online={p.online}
          joined={joined}
          peeled={room.peeled}
          line={line}
          beats={calls}
          onRope={onRope}
          onPull={onPull}
          onPeel={onPeel}
        />
      </Stage>
      <div className="ut-print" aria-hidden="true" />
      <div className={stage.curtain ? 'ut-curtain ut-down' : 'ut-curtain'} aria-hidden="true" />

      <div className="ut-gift-ui">
        <header className={inFilm ? 'ut-gift-top ut-off' : 'ut-gift-top'}>
          <div className="ut-gift-bar">
            {/* A phone that took the elf's end of a demo is not the one the gift is for. */}
            <h1 className="ut-slate">{demo ? (you === 'giver' ? 'You’re the elf now' : 'From the elves') : `For ${gift.to}, from ${gift.from}`}</h1>
            <div className="ut-gift-tools">
              {!p.online && <span className="ut-cam" role="status">Reconnecting…</span>}
              {live && you !== 'spectator' && <CameraToggle on={call.on} failure={call.failure} onChange={call.toggle} />}
              <button
                type="button"
                className="ut-cam"
                role="switch"
                aria-checked={!muted}
                onClick={() => {
                  sfx.setMuted(!muted)
                  setMuted(!muted)
                }}
              >
                Sound<span className="ut-cam-state" aria-hidden="true">{muted ? 'off' : 'on'}</span>
              </button>
            </div>
          </div>
          {you === 'spectator' ? (
            <p className="ut-watching">You are watching. {names.from.charAt(0).toUpperCase() + names.from.slice(1)} and {names.to} {live ? 'are opening it' : 'opened it'}.</p>
          ) : !live && !partnerOnline ? null : (
            <Presence
              you={{ name: me, role: you }}
              partner={{ name: partner, role: partnerRole!, online: partnerOnline, isElf: elf }}
              gauge={gauge}
              call={live ? call : undefined}
              still={inFilm || revealing}
            />
          )}
        </header>

        {live && you !== 'spectator' && (
          <CameraNudge
            partner={partner}
            on={call.on}
            unavailable={!!call.failure}
            demo={demo && elf && you === 'recipient'}
            open={opening && !room.paused && !inFilm}
            onTurnOn={() => call.toggle(true)}
          />
        )}

        <div className="ut-grow" />

        {live && room.phase === 'lobby' && (
          <Lobby
            role={you}
            partner={partner}
            from={names.from}
            to={names.to}
            recipientLink={`${location.origin}/g/${gift.id}`}
            roomCode={`${gift.id.slice(0, 3)}-${gift.id.slice(3, 6)}`.toUpperCase()}
            cameraOn={call.on}
            onCamera={you !== 'spectator' && !call.failure ? () => call.toggle(true) : undefined}
          />
        )}

        {(opening || (revealing && !beats.lit)) && (
          <div className={inFilm || revealing ? 'ut-hud-wrap ut-off' : 'ut-hud-wrap'}>
            {(hint || banner) && (
              <div className="ut-assist">
                {hint && <Hint key={hint} act={hint} />}
                {banner && <DemoBanner mode={gift.mode} link={demoLink} portrait={<LiveElf size={44} />} />}
              </div>
            )}
            {gift.mode === 'pinata' ? (
              <HudPinata ref={hud} role={you} phase={hudPhase} waitingFor={missing} from={names.from} to={names.to} demo={demo} {...pinata} />
            ) : (
              <HudBox role={you} phase={hudPhase} waitingFor={missing} from={names.from} to={names.to} />
            )}
          </div>
        )}

        {(settled || keeping) && (
          <Reveal
            settled={settled}
            role={you}
            from={names.from}
            to={names.to}
            demo={demo}
            giftId={gift.id}
            caption={caption}
            note={live && gift.mode === 'box' ? gift.note : undefined}
            onReact={(emoji) => line.send({ t: 'react', emoji })}
            consent={clip.frames || clip.pending ? { frames: clip.frames, onDone: (outcome) => outcome === 'deleted' && clip.discard(), onState: setSending } : undefined}
            clip={giverClip.clip}
            clipState={room.clip}
            clipLost={giverClip.gaveUp}
          />
        )}
      </div>

      {toast && <p className="ut-toast" role="status">{toast}</p>}
      <Letterbox on={inFilm} slow={beats.slow} />
    </main>
  )
}
