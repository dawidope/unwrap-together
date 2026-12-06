import { RoundedBox, Stats } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { Mesh } from 'three'
import type { LookId, Role } from '../../shared/protocol'
import { PEEL_REVEAL_RATIO, PINATA_HP, RIBBON_HOLD_MS, RIBBON_THRESHOLD, TILE_COUNT, damageFor } from '../../shared/rules'
import { roomEvents } from '../net/events'
import { BoxScene, type BoxPhase } from '../scene/box/BoxScene'
import { EDGE_VAR } from '../scene/Cyclorama'
import { PinataScene } from '../scene/pinata/PinataScene'
import { getQualityTier } from '../scene/quality'
import { Stage } from '../scene/Stage'
import { sceneTheme } from '../scene/theme'

/** Dev page. `/lab` is the bare stage; `/lab?mode=pinata` is the piñata, driven by hand. */
export default function Lab() {
  const mode = new URLSearchParams(location.search).get('mode')
  return mode === 'pinata' ? <PinataLab /> : mode === 'box' ? <BoxLab /> : <StageLab />
}

/** The bare stage with a stand-in gift, for tuning light and framing. */
function StageLab() {
  const [set, setSet] = useState<'day' | 'evening'>('day')
  const [dim, setDim] = useState(0)
  const [guides, setGuides] = useState(false)
  const [phone, setPhone] = useState(false)
  const tier = getQualityTier()

  // The page takes the colour of the canvas border, as every live screen will.
  useEffect(() => {
    const before = document.body.style.background
    document.body.style.background = `var(${EDGE_VAR})`
    return () => {
      document.body.style.background = before
    }
  }, [])

  const ink = set === 'evening' || dim > 0.5 ? '#EFEAE0' : '#1C1A17'

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <div style={phone ? phoneFrame : fullFrame}>
        <Stage set={set} dim={dim}>
          <PlaceholderBox />
          <Stats />
        </Stage>

        {guides && (
          <>
            <div style={{ ...guide, top: sceneTheme.reserved.top, borderColor: ink }} />
            <div style={{ ...guide, bottom: sceneTheme.reserved.bottom, borderColor: ink }} />
          </>
        )}
      </div>

      <div style={{ ...strip, color: ink }}>
        <label>
          <input type="radio" checked={set === 'day'} onChange={() => setSet('day')} /> day
        </label>
        <label>
          <input type="radio" checked={set === 'evening'} onChange={() => setSet('evening')} />{' '}
          evening
        </label>
        <label>
          dim{' '}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={dim}
            onChange={(e) => setDim(Number(e.target.value))}
          />{' '}
          {dim.toFixed(2)}
        </label>
        <button onClick={() => setDim(dim > 0.5 ? 0 : 1)}>{dim > 0.5 ? 'lights up' : 'lights down'}</button>
        <span>
          tier: <b>{tier}</b> (<a href="?q=high">high</a> / <a href="?q=low">low</a> /{' '}
          <a href="?">auto</a>)
        </span>
        <label>
          <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} />{' '}
          phone UI bands
        </label>
        <label>
          <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} />{' '}
          390 x 844 frame
        </label>
        <FestiveLink />
      </div>
    </div>
  )
}

/** A link that turns Christmas on the stage off or on (`?festive=0`), keeping the rest of the address. */
function FestiveLink() {
  const q = new URLSearchParams(location.search)
  const on = q.get('festive') !== '0'
  if (on) q.set('festive', '0')
  else q.delete('festive')
  return (
    <span>
      festive: <b>{on ? 'on' : 'off'}</b> (<a href={`?${q}`}>{on ? 'turn off' : 'turn on'}</a>)
    </span>
  )
}

const fullFrame: CSSProperties = { position: 'absolute', inset: 0 }

/** The size of the phone frames in the direction A mockup, centred on the page. */
const phoneFrame: CSSProperties = {
  position: 'absolute',
  left: '50%',
  top: '50%',
  width: 390,
  height: 844,
  margin: '-422px 0 0 -195px',
}

const strip: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 0,
  display: 'flex',
  flexWrap: 'wrap',
  gap: '6px 18px',
  alignItems: 'center',
  padding: '10px 14px',
  font: '12px/1.4 "DM Mono", monospace',
}

const guide: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  borderTop: '1px dashed',
  opacity: 0.5,
  pointerEvents: 'none',
}

/** A stand-in for the wrapped gift: bone paper, a lid and a cinnabar ribbon cross. */
function PlaceholderBox() {
  const { paper, ribbon } = sceneTheme.looks['bone-cinnabar']
  const body: [number, number, number] = [1.24, 0.84, 1.24]
  const lid: [number, number, number] = [1.32, 0.24, 1.32]
  const band = 0.17
  const height = body[1] + lid[1]

  return (
    <group rotation-y={0.62}>
      <RoundedBox args={body} radius={0.012} position-y={body[1] / 2} castShadow>
        <meshStandardMaterial color={paper} roughness={0.92} />
      </RoundedBox>
      <RoundedBox args={lid} radius={0.012} position-y={body[1] + lid[1] / 2} castShadow>
        <meshStandardMaterial color={paper} roughness={0.92} />
      </RoundedBox>
      {[0, Math.PI / 2].map((turn) => (
        <mesh key={turn} rotation-y={turn} position-y={height / 2 + 0.004} castShadow>
          <boxGeometry args={[band, height + 0.012, lid[2] + 0.012]} />
          <meshStandardMaterial color={ribbon} roughness={0.36} metalness={0.05} />
        </mesh>
      ))}
    </group>
  )
}

/**
 * The piñata with no server: the buttons stand in for the room. A swing that
 * crosses the star becomes a hit, as the server would rule; the rope moves
 * only on this screen.
 */
function PinataLab() {
  const [role, setRole] = useState<Role>('recipient')
  const [interactive, setInteractive] = useState(startsDimmed)
  const [phone, setPhone] = useState(false)
  const [look, setLook] = useState<LookId>(lookFromUrl)
  const [total, setTotal] = useState(0)
  const [round, setRound] = useState(0)
  const [last, setLast] = useState('none yet')
  const totalRef = useRef(0)
  const hitsRef = useRef(0)
  const calls = useRef<HTMLSpanElement>(null)
  const fps = useRef<HTMLSpanElement>(null)
  const lastSeed = useRef<number | null>(null)
  const [long, setLong] = useState(false)
  const [longNote, setLongNote] = useState(false)
  const photoUrl = useLabPhoto()
  const tier = getQualityTier()

  useEffect(() => {
    const before = document.body.style.background
    document.body.style.background = `var(${EDGE_VAR})`
    return () => {
      document.body.style.background = before
    }
  }, [])

  const hit = (damage: number) => {
    totalRef.current = Math.min(PINATA_HP, totalRef.current + damage)
    hitsRef.current++
    setTotal(totalRef.current)
    const crackSeed = Math.floor(Math.random() * 0xffffffff)
    roomEvents.emit({ t: 'hit', damage, total: totalRef.current, crackSeed })
    if (totalRef.current >= PINATA_HP) burst(crackSeed)
  }
  const burst = (seed: number) => {
    lastSeed.current = seed
    setLast(`burst, seed ${seed}`)
    roomEvents.emit({ t: 'burst', seed })
  }
  /** A fresh star, then the same burst again: two runs of one seed should look the same. */
  const again = () => {
    const seed = lastSeed.current
    if (seed === null) return
    reset()
    setTimeout(() => burst(seed), 600)
  }
  const reset = () => {
    totalRef.current = 0
    hitsRef.current = 0
    setTotal(0)
    // There is no "mend" in the protocol: a fresh star is a fresh scene.
    setRound((r) => r + 1)
  }

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <div style={phone ? phoneFrame : fullFrame}>
        <PinataScene
          key={`${round}-${look}`}
          role={role}
          look={look}
          interactive={interactive}
          // Read at mount only: "Rejoin" remounts with the damage so far, as a late joiner would.
          initialDamage={totalRef.current}
          initialHits={hitsRef.current}
          // `?rm=1` plays the burst as a device asking for reduced motion would see it.
          reducedMotion={new URLSearchParams(location.search).get('rm') === '1' ? true : undefined}
          giftId="lab-gift"
          onSwing={(s) => {
            setLast(`${s.hit ? 'hit' : 'miss'}, power ${s.power.toFixed(2)}`)
            if (s.hit) hit(damageFor(true, s.power))
            else roomEvents.emit({ t: 'miss' })
          }}
          onRope={(x, y) => setLast(`rope ${x.toFixed(2)}, ${y.toFixed(2)}`)}
          onBurstDone={() => setLast((l) => `${l} · polaroid landed`)}
          gift={{
            photoUrl,
            message: long ? LONG_MESSAGE : 'It’s the red one from the shop window. You only pretended not to look.',
            from: 'Grandma x',
            note: longNote ? LONG_NOTE : 'Look in the garage.',
          }}
        >
          <Stats />
          <DrawCalls out={calls} fps={fps} />
        </PinataScene>
      </div>

      <div style={{ ...strip, color: '#EFEAE0' }}>
        {(['recipient', 'giver', 'spectator'] as const).map((r) => (
          <label key={r}>
            <input type="radio" checked={role === r} onChange={() => setRole(r)} /> {r}
          </label>
        ))}
        <select
          aria-label="Look"
          value={look}
          onChange={(e) => {
            reset()
            setLook(e.target.value as LookId)
          }}
        >
          {Object.keys(sceneTheme.looks).map((id) => (
            <option key={id}>{id}</option>
          ))}
        </select>
        <button onClick={() => hit(1 + Math.floor(Math.random() * 3))}>Hit</button>
        <button onClick={() => hit(3)}>Hard hit</button>
        <button onClick={() => roomEvents.emit({ t: 'miss' })}>Miss</button>
        <button onClick={reset}>Reset damage</button>
        <button onClick={() => setRound((r) => r + 1)}>Rejoin</button>
        <button onClick={() => burst(Math.floor(Math.random() * 0xffffffff))}>Burst</button>
        <button onClick={again}>Same seed</button>
        <label>
          <input type="checkbox" checked={long} onChange={(e) => setLong(e.target.checked)} /> 280-char message
        </label>
        <label>
          <input type="checkbox" checked={longNote} onChange={(e) => setLongNote(e.target.checked)} /> 120-char note
        </label>
        <span>
          damage <b>{total}</b> / {PINATA_HP} in <b>{hitsRef.current}</b> hits
        </span>
        <span>last: {last}</span>
        <label>
          <input type="checkbox" checked={interactive} onChange={(e) => setInteractive(e.target.checked)} />{' '}
          interactive (lights down)
        </label>
        <label>
          <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} /> 390 x 844 frame
        </label>
        <span>
          tier: <b>{tier}</b> (<a href="?mode=pinata&q=high">high</a> / <a href="?mode=pinata&q=low">low</a> /{' '}
          <a href="?mode=pinata">auto</a>)
        </span>
        <FestiveLink />
        <span>
          draw calls: <span ref={calls}>…</span>
        </span>
        <span>
          burst fps: <span ref={fps}>…</span>
        </span>
      </div>
    </div>
  )
}

/** Counts the draw calls and triangles of a whole frame, every pass included. */
function DrawCalls({ out, fps }: { out: RefObject<HTMLSpanElement | null>; fps?: RefObject<HTMLSpanElement | null> }) {
  const gl = useThree((s) => s.gl)
  const shown = useRef(0)
  // Frame times over the seven seconds after a burst: the average rate, the slowest frame and the most draw calls.
  const meter = useRef({ until: 0, frames: 0, since: 0, worst: 0, calls: 0, before: 0 })

  useEffect(
    () =>
      roomEvents.on((e) => {
        if (e.t !== 'burst') return
        const now = performance.now()
        meter.current = { until: now + 7000, frames: 0, since: now, worst: 0, calls: 0, before: now }
      }),
    [],
  )

  useEffect(() => {
    gl.info.autoReset = false
    return () => {
      gl.info.autoReset = true
    }
  }, [gl])

  // Runs before anything is drawn: what has piled up since is the previous frame.
  useFrame(() => {
    const { calls, triangles } = gl.info.render
    const programs = gl.info.programs?.length ?? 0
    gl.info.reset()
    const m = meter.current
    const now = performance.now()
    if (m.until) {
      m.frames++
      m.worst = Math.max(m.worst, now - m.before)
      m.calls = Math.max(m.calls, calls)
      m.before = now
      if (now >= m.until) {
        m.until = 0
        const text = `${((m.frames * 1000) / (now - m.since)).toFixed(1)} avg, slowest frame ${m.worst.toFixed(0)} ms, ${m.calls} draw calls`
        if (fps?.current) fps.current.textContent = text
        ;(window as unknown as { burstFps?: string }).burstFps = text
      }
    }
    if (out.current && performance.now() - shown.current > 500) {
      shown.current = performance.now()
      out.current.textContent = `${calls} (${Math.round(triangles / 1000)}k triangles, ${programs} programs)`
    }
  }, -100)

  return null
}

/** `?look=fir-brass` starts the lab in that look. */
function lookFromUrl(): LookId {
  const asked = new URLSearchParams(location.search).get('look') ?? ''
  return asked in sceneTheme.looks ? (asked as LookId) : 'bone-cinnabar'
}

/** `?lit=1` starts the lab with the lights up (not interactive). */
const startsDimmed = () => new URLSearchParams(location.search).get('lit') !== '1'

/** 120 characters: the longest note the API takes. */
const LONG_NOTE =
  'Look in the garage, behind the paint tins on the top shelf. Bring a torch and do not, whatever you do, tell your father.'

/**
 * The box with no server: this page plays the room. It rules on the ribbon as
 * the server would (both ends past the mark, held for a moment), echoes peels
 * and calls the reveal at 85%. The partner can be faked: they pull when you do.
 */
function BoxLab() {
  const [role, setRole] = useState<Role>('recipient')
  const [interactive, setInteractive] = useState(startsDimmed)
  const [phone, setPhone] = useState(false)
  const [fake, setFake] = useState(true)
  const [look, setLook] = useState<LookId>(lookFromUrl)
  const [phase, setPhase] = useState<BoxPhase>('together')
  const [round, setRound] = useState(0)
  const [last, setLast] = useState('none yet')
  const [count, setCount] = useState(0)
  const calls = useRef<HTMLSpanElement>(null)
  const tier = getQualityTier()
  const room = useRef({ mine: 0, theirs: 0, bothSince: 0, peeled: new Set<number>(), fake, phase, role })
  const peeling = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  useEffect(() => () => clearInterval(peeling.current), [])
  room.current.fake = fake
  room.current.phase = phase
  room.current.role = role

  useEffect(() => {
    const before = document.body.style.background
    document.body.style.background = `var(${EDGE_VAR})`
    return () => {
      document.body.style.background = before
    }
  }, [])

  // The partner and the server's ruling on the ribbon, ten times a second.
  useEffect(() => {
    const timer = setInterval(() => {
      const r = room.current
      if (r.phase !== 'together') return
      if (r.fake) {
        // They follow your pull, a little behind and never quite as hard.
        r.theirs += ((r.mine > 0.05 ? Math.min(1, r.mine * 0.95 + 0.1) : 0) - r.theirs) * 0.22
        roomEvents.emit({ t: 'pull', role: r.role === 'giver' ? 'recipient' : 'giver', amount: r.theirs })
      }
      const both = r.mine >= RIBBON_THRESHOLD && r.theirs >= RIBBON_THRESHOLD
      if (!both) r.bothSince = 0
      else if (!r.bothSince) r.bothSince = performance.now()
      else if (performance.now() - r.bothSince >= RIBBON_HOLD_MS) setPhase('open')
    }, 100)
    return () => clearInterval(timer)
  }, [])

  const peeled = (tiles: number[]) => {
    const r = room.current
    for (const id of tiles) r.peeled.add(id)
    setCount(r.peeled.size)
    if (r.peeled.size >= TILE_COUNT * PEEL_REVEAL_RATIO) setPhase('reveal')
  }
  /** Somebody else peels: a stroke of tiles, batch after batch, until 85% are off. */
  const peelMost = () => {
    setPhase((now) => (now === 'together' ? 'open' : now))
    const order = Array.from({ length: TILE_COUNT }, (_, id) => id).filter((id) => !room.current.peeled.has(id))
    // Row by row, there and back, like a finger working down each face.
    order.sort((a, b) => {
      const row = (id: number) => Math.floor(id / 8)
      const col = (id: number) => (row(id) % 2 ? 7 - (id % 8) : id % 8)
      return row(a) - row(b) || col(a) - col(b)
    })
    const need = Math.ceil(TILE_COUNT * PEEL_REVEAL_RATIO) - room.current.peeled.size
    let at = 0
    clearInterval(peeling.current)
    peeling.current = setInterval(() => {
      const tiles = order.slice(at, Math.min(at + 3, need))
      at += 3
      if (!tiles.length) return clearInterval(peeling.current)
      roomEvents.emit({ t: 'peel', tiles })
      peeled(tiles)
    }, 30)
  }
  const reset = () => {
    clearInterval(peeling.current)
    room.current = { ...room.current, mine: 0, theirs: 0, bothSince: 0, peeled: new Set() }
    setCount(0)
    setPhase('together')
    setRound((n) => n + 1)
  }

  const dark = interactive && phase !== 'reveal'
  const self = '?mode=box'

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <div style={phone ? phoneFrame : fullFrame}>
        <BoxScene
          key={round}
          role={role}
          look={look}
          interactive={interactive}
          phase={phase}
          onPull={(amount) => {
            room.current.mine = amount
            setLast(`pull ${amount.toFixed(2)}`)
          }}
          onPeel={(tiles) => {
            setLast(`peel ${tiles.length} tiles`)
            peeled(tiles)
          }}
          onLidOpen={() => setLast('lid open')}
          onRevealDone={() => setLast('reveal done')}
          reveal={(opened) => <PolaroidStandIn opened={opened} />}
        >
          <Stats />
          <DrawCalls out={calls} />
        </BoxScene>
      </div>

      <div style={{ ...strip, color: dark ? '#EFEAE0' : '#1C1A17' }}>
        {(['recipient', 'giver', 'spectator'] as const).map((r) => (
          <label key={r}>
            <input type="radio" checked={role === r} onChange={() => setRole(r)} /> {r}
          </label>
        ))}
        <label>
          <input type="checkbox" checked={fake} onChange={(e) => setFake(e.target.checked)} /> Fake partner pulls
        </label>
        <select aria-label="Look" value={look} onChange={(e) => {
            reset()
            setLook(e.target.value as LookId)
          }}>
          {Object.keys(sceneTheme.looks).map((id) => (
            <option key={id}>{id}</option>
          ))}
        </select>
        <button onClick={() => setPhase((now) => (now === 'together' ? 'open' : now))}>Ribbon releases</button>
        <button onClick={peelMost}>Peel 85%</button>
        <button onClick={reset}>Reset</button>
        <span>
          phase <b>{phase}</b>, peeled <b>{count}</b> / {TILE_COUNT}
        </span>
        <span>last: {last}</span>
        <label>
          <input type="checkbox" checked={interactive} onChange={(e) => setInteractive(e.target.checked)} />{' '}
          interactive (lights down)
        </label>
        <label>
          <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} /> 390 x 844 frame
        </label>
        <span>
          tier: <b>{tier}</b> (<a href={`${self}&q=high`}>high</a> / <a href={`${self}&q=low`}>low</a> /{' '}
          <a href={self}>auto</a>)
        </span>
        <FestiveLink />
        <span>
          draw calls: <span ref={calls}>…</span>
        </span>
      </div>
    </div>
  )
}

/** Stands where the polaroid will: a card that rises out of the box when the lid pops. */
function PolaroidStandIn({ opened }: { opened: boolean }) {
  const card = useRef<Mesh>(null)
  const rise = useRef({ y: -0.4, speed: 0 })
  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30)
    const r = rise.current
    if (!opened) return
    r.speed += (60 * (0.5 - r.y) - 9 * r.speed) * dt
    r.y += r.speed * dt
    if (card.current) card.current.position.y = r.y
  })
  return (
    <mesh ref={card} position-y={-0.4} rotation-z={-0.05}>
      <boxGeometry args={[0.56, 0.68, 0.012]} />
      <meshStandardMaterial color="#F7F4EE" roughness={0.6} />
    </mesh>
  )
}

const LONG_MESSAGE =
  'It’s the red one from the shop window, the one you stood in front of for ten whole minutes in October and then told me was far too much. You only pretended not to look. I went back the next morning before you could change your mind. Wear it on the first cold day, and think of me. All my love.'

/**
 * A photo for the lab's polaroid: the demo gift's, if a server is there to
 * give it, and a drawn one if not.
 */
function useLabPhoto(): string {
  const drawn = useRef<string>(null)
  if (drawn.current === null) drawn.current = drawPhoto()
  const [url, setUrl] = useState(drawn.current)

  useEffect(() => {
    let live = true
    const demo = '/api/photos/demo'
    fetch(demo, { method: 'HEAD' })
      .then((r) => {
        if (live && r.ok && (r.headers.get('content-type') ?? '').startsWith('image/')) setUrl(demo)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  return url
}

/** A stand-in snapshot: a red bicycle against a winter window, more or less. */
function drawPhoto(): string {
  const c = document.createElement('canvas')
  c.width = c.height = 600
  const g = c.getContext('2d')!
  const sky = g.createLinearGradient(0, 0, 0, 600)
  sky.addColorStop(0, '#31455e')
  sky.addColorStop(0.55, '#c98f6a')
  sky.addColorStop(1, '#5b3a2e')
  g.fillStyle = sky
  g.fillRect(0, 0, 600, 600)
  // Lights out of focus.
  for (let i = 0; i < 26; i++) {
    const x = (i * 197) % 600
    const y = 60 + ((i * 113) % 260)
    const r = 14 + ((i * 37) % 30)
    g.fillStyle = `hsla(${30 + ((i * 47) % 40)}, 90%, 72%, 0.28)`
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = '#3a2620'
  g.fillRect(0, 470, 600, 130)
  // The bicycle.
  g.strokeStyle = '#b3261a'
  g.lineWidth = 14
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const x of [190, 420]) {
    g.beginPath()
    g.arc(x, 420, 86, 0, Math.PI * 2)
    g.stroke()
  }
  g.beginPath()
  g.moveTo(190, 420)
  g.lineTo(270, 280)
  g.lineTo(390, 280)
  g.lineTo(420, 420)
  g.moveTo(270, 280)
  g.lineTo(310, 420)
  g.lineTo(390, 280)
  g.moveTo(190, 420)
  g.lineTo(310, 420)
  g.moveTo(255, 250)
  g.lineTo(290, 250)
  g.moveTo(385, 280)
  g.lineTo(375, 225)
  g.lineTo(415, 215)
  g.stroke()
  return c.toDataURL('image/jpeg', 0.9)
}
