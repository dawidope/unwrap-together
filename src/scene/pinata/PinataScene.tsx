import { useState, type JSX, type ReactNode } from 'react'
import { Stage } from '../Stage'
import { BURST_DOLLY, PINATA_CAMERA_TARGET, Pinata, type PinataProps } from './Pinata'

/**
 * The piñata on a Stage of its own: the evening set, lights down while it is
 * `interactive`, the push-in at the burst and the lights back up as the
 * polaroid lands. For the lab, and for any page that shows nothing else.
 *
 * A page that keeps one Stage across its phases mounts `<Pinata>` inside it
 * instead and applies the same beats itself.
 *
 * `children` are drawn inside the Stage, beside the piñata (the lab's stats).
 */
export function PinataScene(p: PinataProps & { children?: ReactNode }): JSX.Element {
  const [pushed, setPushed] = useState(false)
  const [lit, setLit] = useState(false)
  const { children, ...pinata } = p
  return (
    <Stage
      set="evening"
      dim={p.interactive && !lit ? 1 : 0}
      cameraTarget={PINATA_CAMERA_TARGET}
      dolly={pushed ? BURST_DOLLY : 1}
    >
      <Pinata
        {...pinata}
        onSlowMo={(active) => {
          if (active) setPushed(true)
          p.onSlowMo?.(active)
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
