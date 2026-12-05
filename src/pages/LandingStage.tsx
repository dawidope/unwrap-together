import { useEffect } from 'react'
import { Box } from '../scene/box/Box'
import { Stage } from '../scene/Stage'
import { Turntable } from '../scene/Turntable'

const nothing = () => undefined

/** The live studio for the landing page: the day set and the wrapped box, tied and untouched, turning slowly. */
export default function LandingStage(p: { onReady?(): void }) {
  const { onReady } = p
  useEffect(() => onReady?.(), [onReady])
  return (
    <Stage set="day" dim={0}>
      <Turntable turning>
        <Box role="spectator" look="bone-cinnabar" interactive={false} onPull={nothing} onPeel={nothing} onRevealDone={nothing} />
      </Turntable>
    </Stage>
  )
}
