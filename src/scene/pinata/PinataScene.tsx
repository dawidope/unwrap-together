import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { Stage } from '../Stage'
import { sceneTheme } from '../theme'
import { BURST_DOLLY, PINATA_CAMERA_TARGET, Pinata, type PinataProps } from './Pinata'

type Vec3 = [number, number, number]

/**
 * The piñata on a Stage of its own: the evening set, lights down while it is
 * `interactive`, the push-in at the burst, the camera going over to the gift
 * as the polaroid falls, and the lights back up as it lands. For the lab,
 * and for any page that shows nothing else.
 *
 * A page that keeps one Stage across its phases mounts `<Pinata>` inside it
 * instead and applies the same beats itself.
 *
 * `children` are drawn inside the Stage, beside the piñata (the lab's stats).
 */
export function PinataScene(p: PinataProps & { children?: ReactNode }): JSX.Element {
  const [dolly, setDolly] = useState(1)
  const [aim, setAim] = useState<Vec3>(PINATA_CAMERA_TARGET)
  const [lit, setLit] = useState(false)
  const [snap, setSnap] = useState(false)
  const target = useEasedTarget(aim, snap ? 0 : sceneTheme.dollySeconds)
  const { children, ...pinata } = p
  return (
    <Stage set="evening" dim={p.interactive && !lit ? 1 : 0} cameraTarget={target} dolly={dolly}>
      <Pinata
        {...pinata}
        onSlowMo={(active) => {
          if (active) setDolly(BURST_DOLLY)
          p.onSlowMo?.(active)
        }}
        onRevealCamera={(view) => {
          // Reduced motion: a cut, not a move. The Stage always eases `dolly`,
          // so that keeps its value and only the aim changes.
          setSnap(view.snap)
          setAim(view.target)
          // (Unless the gift would not fit at this distance: then it has to.)
          if (!view.snap || view.dolly > 1) setDolly(view.dolly)
          p.onRevealCamera?.(view)
        }}
        onRevealLights={() => {
          setLit(true)
          p.onRevealLights?.()
        }}
      />
      {children}
    </Stage>
  )
}

/**
 * The Stage eases `dolly` but takes a new `cameraTarget` at once. This moves
 * the target there over about `seconds`, at the same pace as the dolly, and
 * only renders while it is moving. With `seconds` 0 it goes there at once.
 */
function useEasedTarget(goal: Vec3, seconds: number): Vec3 {
  const [at, setAt] = useState<Vec3>(goal)
  const now = useRef(at)
  const [gx, gy, gz] = goal

  useEffect(() => {
    let frame = 0
    let before = performance.now()
    const tick = (time: number) => {
      const dt = Math.min((time - before) / 1000, 0.1)
      before = time
      const [x, y, z] = now.current
      // The same curve as the Stage's own easing: most of the way in `seconds`.
      const k = seconds > 0 ? 1 - Math.exp((-4.6 / seconds) * dt) : 1
      const next: Vec3 = [x + (gx - x) * k, y + (gy - y) * k, z + (gz - z) * k]
      const left = Math.hypot(gx - next[0], gy - next[1], gz - next[2])
      now.current = left < 0.002 ? [gx, gy, gz] : next
      setAt(now.current)
      if (left >= 0.002) frame = requestAnimationFrame(tick)
    }
    if (Math.hypot(gx - now.current[0], gy - now.current[1], gz - now.current[2]) > 0) {
      frame = requestAnimationFrame(tick)
    }
    return () => cancelAnimationFrame(frame)
  }, [gx, gy, gz, seconds])

  return at
}
