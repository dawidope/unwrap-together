import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Box } from '../scene/box/Box'
import { Stage } from '../scene/Stage'
import { Turntable } from '../scene/Turntable'

const nothing = () => undefined

/** Says so once the studio has really drawn: after a couple of frames, not on mount, when WebGL may yet fail. */
function Drawn(p: { then?(): void }) {
  const frames = useRef(0)
  useFrame(() => {
    if (++frames.current === 3) p.then?.()
  })
  return null
}

/** The live studio for the landing page: the day set and the wrapped box, tied and untouched, turning slowly, with a sprig of fir and a bauble beside it. */
export default function LandingStage(p: { onReady?(): void }) {
  return (
    <Stage set="day" dim={0} festive="hero">
      <Turntable turning>
        <Box role="spectator" look="bone-cinnabar" interactive={false} onPull={nothing} onPeel={nothing} onRevealDone={nothing} />
      </Turntable>
      <Drawn then={p.onReady} />
    </Stage>
  )
}
