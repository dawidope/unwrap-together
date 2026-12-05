import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { Stage } from '../Stage'
import { Box, type BoxProps } from './Box'
import { BOX_CAMERA_TARGET } from './layout'

export { Box, type BoxPhase, type BoxProps } from './Box'
export { BOX_CAMERA_TARGET } from './layout'

/**
 * The box on a stage of its own, for the lab and for anything that wants the
 * whole scene in one piece. The gift page keeps one `<Stage>` for its whole
 * life and puts `<Box>` in it instead.
 *
 * The lights are down while the opening is live, and come back up after the
 * light from the box has flooded out. `children` are drawn inside the stage.
 */
export function BoxScene(p: BoxProps & { children?: ReactNode }): JSX.Element {
  const [lightsUp, setLightsUp] = useState(p.phase === 'reveal')
  useEffect(() => {
    if (p.phase !== 'reveal') setLightsUp(false)
  }, [p.phase])

  return (
    <Stage set="day" dim={p.interactive && !lightsUp ? 1 : 0} cameraTarget={BOX_CAMERA_TARGET}>
      <Box
        {...p}
        onLightsUp={() => {
          setLightsUp(true)
          p.onLightsUp?.()
        }}
      />
      {p.children}
    </Stage>
  )
}
