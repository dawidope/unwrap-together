import { RoundedBox, Stats } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { Role } from '../../shared/protocol'
import { PINATA_HP, damageFor } from '../../shared/rules'
import { roomEvents } from '../net/events'
import { EDGE_VAR } from '../scene/Cyclorama'
import { PinataScene } from '../scene/pinata/PinataScene'
import { getQualityTier } from '../scene/quality'
import { Stage } from '../scene/Stage'
import { sceneTheme } from '../scene/theme'

/** Dev page. `/lab` is the bare stage; `/lab?mode=pinata` is the piñata, driven by hand. */
export default function Lab() {
  const mode = new URLSearchParams(location.search).get('mode')
  return mode === 'pinata' ? <PinataLab /> : <StageLab />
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
      </div>
    </div>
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
  const [interactive, setInteractive] = useState(true)
  const [phone, setPhone] = useState(false)
  const [total, setTotal] = useState(0)
  const [round, setRound] = useState(0)
  const [last, setLast] = useState('none yet')
  const totalRef = useRef(0)
  const calls = useRef<HTMLSpanElement>(null)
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
    setTotal(totalRef.current)
    const crackSeed = Math.floor(Math.random() * 0xffffffff)
    roomEvents.emit({ t: 'hit', damage, total: totalRef.current, crackSeed })
    if (totalRef.current >= PINATA_HP) roomEvents.emit({ t: 'burst', seed: crackSeed })
  }
  const reset = () => {
    totalRef.current = 0
    setTotal(0)
    // There is no "mend" in the protocol: a fresh star is a fresh scene.
    setRound((r) => r + 1)
  }

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <div style={phone ? phoneFrame : fullFrame}>
        <PinataScene
          key={round}
          role={role}
          look="bone-cinnabar"
          interactive={interactive}
          onSwing={(s) => {
            setLast(`${s.hit ? 'hit' : 'miss'}, power ${s.power.toFixed(2)}`)
            if (s.hit) hit(damageFor(true, s.power))
            else roomEvents.emit({ t: 'miss' })
          }}
          onRope={(x, y) => setLast(`rope ${x.toFixed(2)}, ${y.toFixed(2)}`)}
          onBurstDone={() => setLast('burst (Task 9 goes here)')}
        >
          <Stats />
          <DrawCalls out={calls} />
        </PinataScene>
      </div>

      <div style={{ ...strip, color: '#EFEAE0' }}>
        {(['recipient', 'giver', 'spectator'] as const).map((r) => (
          <label key={r}>
            <input type="radio" checked={role === r} onChange={() => setRole(r)} /> {r}
          </label>
        ))}
        <button onClick={() => hit(1 + Math.floor(Math.random() * 3))}>Hit</button>
        <button onClick={() => roomEvents.emit({ t: 'miss' })}>Miss</button>
        <button onClick={reset}>Reset damage</button>
        <span>
          damage <b>{total}</b> / {PINATA_HP}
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
        <span>
          draw calls: <span ref={calls}>…</span>
        </span>
      </div>
    </div>
  )
}

/** Counts the draw calls and triangles of a whole frame, every pass included. */
function DrawCalls({ out }: { out: RefObject<HTMLSpanElement | null> }) {
  const gl = useThree((s) => s.gl)
  const shown = useRef(0)

  useEffect(() => {
    gl.info.autoReset = false
    return () => {
      gl.info.autoReset = true
    }
  }, [gl])

  // Runs before anything is drawn: what has piled up since is the previous frame.
  useFrame(() => {
    const { calls, triangles } = gl.info.render
    gl.info.reset()
    if (out.current && performance.now() - shown.current > 500) {
      shown.current = performance.now()
      out.current.textContent = `${calls} (${Math.round(triangles / 1000)}k triangles)`
    }
  }, -100)

  return null
}
