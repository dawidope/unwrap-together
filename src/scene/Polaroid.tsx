import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { CanvasTexture, MathUtils, SRGBColorSpace, TextureLoader, type Group, type MeshStandardMaterial, type Texture } from 'three'
import { sfx } from '../audio/sfx'
import { BORDER, PHOTO, PRINT_W, drawPrint, drawSlip, whenFacesReady } from './polaroidArt'
import { PRINT_LEAN, SLIP_LEAN, polaroidView, slipFront, type View } from './polaroidView'
import { getQualityTier } from './quality'
import { timeScale } from './slowmo'
import { FLOOR_Y } from './Stage'

/** Width of the print in world units; everything else follows from the mockup's proportions. */
const WIDTH = 1.14
const UNIT = WIDTH / PRINT_W
const THICK = 0.012

/** Paper gives back a little more light than the set puts on it, so white stays white under the film curve. */
const PAPER_GLOW = 0.3

const DEG = Math.PI / 180

/** How a sheet comes down and where it ends up. Angles in radians, lengths in world units. */
type Fall = {
  /** Where its lower edge rests on the floor. */
  x: number
  z: number
  /** How far it leans back from upright, its turn in the plane of the picture, and about the vertical. */
  lean: number
  roll: number
  yaw: number
  /** Height it starts from, seconds it takes, and how wide it swings on the way. */
  from: number
  seconds: number
  sway: number
  swings: number
  phase: number
}

/**
 * The print stands on its lower edge and leans back, as a photograph propped
 * on a studio floor: laid flat it could not be read from the camera's height.
 */
const PRINT_FALL: Fall = { x: 0.04, z: 0, lean: PRINT_LEAN, roll: -2.6 * DEG, yaw: 3 * DEG, from: 3.5, seconds: 2.6, sway: 0.34, swings: 1.6, phase: 0.6 }
/** The slip's own fall; where it lands depends on the shape of the picture (`slipFall`). */
const SLIP_FALL: Fall = { x: 0, z: 0, lean: 0, roll: -5 * DEG, yaw: 8 * DEG, from: 3.3, seconds: 2.5, sway: 0.3, swings: 2.1, phase: 2.4 }

/**
 * Where the slip comes to rest. In a wide picture it stands beside the
 * print, to its left. A tall picture has no room beside the print, so the
 * slip lies in front of it, far enough forward that from the camera its top
 * edge stays just under the print's lower edge.
 */
function slipFall(portrait: boolean, width: number, height: number): Fall {
  const left = PRINT_FALL.x - WIDTH / 2
  if (!portrait) {
    return { ...SLIP_FALL, x: left - 0.14 - width / 2, z: PRINT_FALL.z + 0.12, lean: 20 * DEG, yaw: 10 * DEG }
  }
  return { ...SLIP_FALL, x: left - 0.04 + width / 2, z: PRINT_FALL.z + slipFront(height), lean: SLIP_LEAN, yaw: 4 * DEG }
}
/** The slip leaves a little after the print. */
const SLIP_AFTER = 0.5
/** The settle after touching down: seconds until the sheet is still. */
const SETTLE = 0.55
/** With reduced motion the sheets come straight down, quickly. */
const QUICK = { seconds: 0.9, sway: 0.06 }

/**
 * Places a sheet `t` seconds into its fall. It comes down like a leaf: it
 * slips from side to side, tilting into each slip, and every swing is
 * smaller than the last. After touching down it rocks once, by about a
 * degree, and is still.
 */
function place(g: Group, f: Fall, t: number, width: number, quick: boolean): void {
  const seconds = quick ? QUICK.seconds : f.seconds
  const sway = quick ? QUICK.sway : f.sway
  const u = MathUtils.clamp(t / seconds, 0, 1)
  // Falls steadily, and slows into the floor.
  const left = (1 - u) * (1 - u) * (1 + 0.9 * u)
  const swing = Math.pow(1 - u, 0.85)
  const a = f.phase + u * f.swings * Math.PI * 2

  let roll = f.roll - 0.5 * swing * Math.cos(a) * (sway / 0.34)
  let lean = f.lean + 0.42 * swing * Math.sin(a * 0.5 + 1) * (sway / 0.34)
  const yaw = f.yaw + 0.5 * swing * Math.sin(a * 0.7) * (sway / 0.34)

  const after = t - seconds
  if (after > 0) {
    roll += 1 * DEG * Math.sin(after * 15) * Math.exp(-after * 6.5)
    lean += 2.2 * DEG * Math.sin(after * 11) * Math.exp(-after * 5.5)
  }

  // The lower corner, not the middle of the edge, is what touches the floor.
  const corner = (width / 2) * Math.abs(Math.sin(roll)) * Math.cos(lean)
  g.position.set(
    f.x + sway * swing * Math.sin(a),
    FLOOR_Y + corner + f.from * left + 0.07 * swing * Math.cos(a * 2),
    f.z,
  )
  g.rotation.set(-lean, yaw, roll, 'YXZ')
}

/** Loads the photo; null until it is here, and for good if it cannot be had. */
function usePhoto(url: string): Texture | null {
  const gl = useThree((s) => s.gl)
  const [photo, setPhoto] = useState<Texture | null>(null)

  useEffect(() => {
    let live = true
    let loaded: Texture | null = null
    const loader = new TextureLoader()
    loader.setCrossOrigin('anonymous')
    loader.load(
      url,
      (texture) => {
        if (!live) return texture.dispose()
        loaded = texture
        texture.colorSpace = SRGBColorSpace
        texture.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
        // Fill the square window: crop the longer side.
        const { width, height } = texture.image as { width: number; height: number }
        if (width > height) {
          texture.repeat.set(height / width, 1)
          texture.offset.set((1 - height / width) / 2, 0)
        } else {
          texture.repeat.set(1, width / height)
          texture.offset.set(0, (1 - width / height) / 2)
        }
        // On the card before it is seen, so it does not stall the fall.
        gl.initTexture(texture)
        setPhoto(texture)
      },
      undefined,
      () => undefined,
    )
    return () => {
      live = false
      loaded?.dispose()
      setPhoto(null)
    }
  }, [url, gl])

  return photo
}

/** A canvas as a texture that is dropped with the component. */
function usePrinted(canvas: HTMLCanvasElement | null): CanvasTexture | null {
  const gl = useThree((s) => s.gl)
  const texture = useMemo(() => {
    if (!canvas) return null
    const t = new CanvasTexture(canvas)
    t.colorSpace = SRGBColorSpace
    t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    return t
  }, [canvas, gl])
  useEffect(() => () => texture?.dispose(), [texture])
  return texture
}

/**
 * The gift itself: a polaroid of the giver's photo with their message in
 * their handwriting, and the note on a slip of its own beside it. It drifts
 * down like a leaf, settles on the floor leaning back, and calls `landed`
 * once it is still.
 *
 * Draw it inside a `Stage`. While `hold` is set it waits out of sight, with
 * its textures and shaders made ready; it starts to fall when `hold` clears.
 * `framing` is called as it starts to fall, with the camera view that holds
 * the print and the slip inside the Stage's free band once they have landed.
 * `settling` is called just before it touches down, which is when the lights
 * should come back up. `quick` is for reduced motion.
 */
export function Polaroid(p: {
  photoUrl: string
  message: string
  from: string
  note?: string
  landed(): void
  hold?: boolean
  quick?: boolean
  framing?(view: View): void
  settling?(): void
  /**
   * Comes up from below its resting place instead of falling to it: out of
   * an open box. The note is not drawn then (there is no floor in a box to
   * lay it on), no thump is played and `framing` is not called.
   */
  rise?: boolean
  /**
   * Already where it ends up, developed and still, from the first frame: a
   * gift that was opened before. `framing` is still called; `settling`,
   * `landed` and the thump are not.
   */
  rest?: boolean
}): JSX.Element {
  const density = getQualityTier() === 'high' ? 5 : 4
  const photo = usePhoto(p.photoUrl)

  // The blank print at once; the words when the faces have arrived, and
  // again if they arrive after a first writing in a fallback face.
  const [written, setWritten] = useState(0)
  useEffect(() => whenFacesReady(() => setWritten((n) => n + 1)), [])

  const print = useMemo(
    () => drawPrint({ message: p.message, from: p.from, density, written: written > 0 }),
    [p.message, p.from, density, written],
  )
  const slip = useMemo(
    () => (p.note?.trim() && written > 0 && !p.rise ? drawSlip({ note: p.note, density }) : null),
    [p.note, density, written, p.rise],
  )
  const portrait = useThree((s) => s.size.height > s.size.width)
  const slipTo = useMemo(
    () => (slip ? slipFall(portrait, slip.width * UNIT, slip.height * UNIT) : SLIP_FALL),
    [slip, portrait],
  )
  const printMap = usePrinted(print.canvas)
  const slipMap = usePrinted(slip?.canvas ?? null)

  const height = print.height * UNIT
  // Rising: from just under its own height below, straight up, slowing as it arrives.
  const printTo = useMemo<Fall>(
    () => (p.rise ? { x: 0, z: 0, lean: 8 * DEG, roll: -2.6 * DEG, yaw: 0, from: -(height + 0.2), seconds: 1.5, sway: 0.03, swings: 0.4, phase: 0 } : PRINT_FALL),
    [p.rise, height],
  )
  const sheet = useRef<Group>(null)
  const noteSheet = useRef<Group>(null)
  const picture = useRef<MeshStandardMaterial>(null)

  const props = useRef(p)
  props.current = p
  const state = useMemo(
    () => (p.rest ? { t: 60, framed: false, settling: true, thumped: true, landed: true } : { t: 0, framed: false, settling: false, thumped: false, landed: false }),
    // Read once: a print does not come to rest twice.
    [],
  )
  const canvas = useThree((s) => s.size)

  useFrame((_, delta) => {
    const now = props.current
    const quick = !!now.quick
    if (!now.hold) state.t += Math.min(delta, 1 / 30) * timeScale.value
    const t = state.t
    const seconds = quick ? QUICK.seconds : printTo.seconds

    if (sheet.current) {
      place(sheet.current, printTo, t, WIDTH, quick)
      // Out of sight, but drawn: nothing is left to compile or upload when it falls.
      if (now.hold) sheet.current.position.y = 40
    }
    if (noteSheet.current) {
      const late = quick ? 0.15 : SLIP_AFTER
      place(noteSheet.current, slipTo, t - late, slip ? slip.width * UNIT : 0.5, quick)
      if (now.hold || t < late) noteSheet.current.position.y = 40
    }
    // The picture comes up out of the dark as it falls, as a polaroid does.
    if (picture.current) {
      const developed = MathUtils.smoothstep(t, seconds * 0.15, seconds + 0.6)
      picture.current.color.setScalar(developed)
      picture.current.emissive.setScalar(developed * PAPER_GLOW)
    }

    if (now.hold) return
    if (!state.framed && !now.rise) {
      state.framed = true
      now.framing?.(
        polaroidView({
          width: canvas.width,
          height: canvas.height,
          printHeight: height,
          slipFront: slip && portrait ? slipTo.z - PRINT_FALL.z : 0,
        }),
      )
    }
    if (!state.settling && t >= seconds - 0.45) {
      state.settling = true
      now.settling?.()
    }
    if (!state.thumped && t >= seconds) {
      state.thumped = true
      if (!now.rise) sfx.play('thump')
    }
    const last = seconds + SETTLE + (slip ? (quick ? 0.15 : SLIP_AFTER) : 0)
    if (!state.landed && t >= last) {
      state.landed = true
      now.landed()
    }
  })

  const window = PHOTO * UNIT
  return (
    <>
      <group ref={sheet} position-y={40}>
        <group position-y={height / 2}>
          <mesh frustumCulled={false}>
            <boxGeometry args={[WIDTH, height, THICK]} />
            <meshStandardMaterial color="#EDE8DD" roughness={0.8} />
          </mesh>
          <mesh position-z={THICK / 2 + 0.0008} frustumCulled={false}>
            <planeGeometry args={[WIDTH, height]} />
            <meshStandardMaterial map={printMap} roughness={0.62} emissive="#ffffff" emissiveMap={printMap} emissiveIntensity={PAPER_GLOW} />
          </mesh>
          {photo && (
            <mesh position={[0, height / 2 - (BORDER + PHOTO / 2) * UNIT, THICK / 2 + 0.0016]}>
              <planeGeometry args={[window, window]} />
              <meshStandardMaterial ref={picture} map={photo} roughness={0.5} color="#000000" emissive="#000000" emissiveMap={photo} />
            </mesh>
          )}
        </group>
      </group>

      {slip && (
        <group ref={noteSheet} position-y={40}>
          <mesh position-y={(slip.height * UNIT) / 2}>
            <boxGeometry args={[slip.width * UNIT, slip.height * UNIT, 0.004]} />
            <meshStandardMaterial color="#E4DED2" roughness={0.9} />
          </mesh>
          <mesh position={[0, (slip.height * UNIT) / 2, 0.0028]} frustumCulled={false}>
            <planeGeometry args={[slip.width * UNIT, slip.height * UNIT]} />
            <meshStandardMaterial map={slipMap} roughness={0.85} emissive="#ffffff" emissiveMap={slipMap} emissiveIntensity={PAPER_GLOW} />
          </mesh>
        </group>
      )}
    </>
  )
}
