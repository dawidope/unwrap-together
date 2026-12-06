import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Box } from '../scene/box/Box'
import { Stage, type Framing } from '../scene/Stage'
import { getQualityTier } from '../scene/quality'
import { Turntable } from '../scene/Turntable'
import { TagTwine } from '../scene/twine/TagTwine'

const nothing = () => undefined

/** Says so once the studio has really drawn: after a couple of frames, not on mount, when WebGL may yet fail. */
function Drawn(p: { then?(): void }) {
  const frames = useRef(0)
  useFrame(() => {
    if (++frames.current === 3) p.then?.()
  })
  return null
}

/**
 * Where the gift sits on the landing page. The canvas fills the first screen and the tag is laid
 * over it.
 * - `beside`: the tag takes the left two fifths, so the gift stands to the right of it.
 * - `above`: the tag is the bottom sheet, so the gift stands above it.
 */
export type LandingLayout = 'beside' | 'above'

const beside = (): Framing => ({ x: 0.69, y: 0.52, tall: 0.5, wide: 0.42 })
const above = (): Framing => ({ x: 0.5, y: 0.37, tall: 0.4, wide: 0.86 })
/** The bar of links over the top of the first screen, in px. */
const NAV = 44
/** `above`, when the page says how many px its tag takes at the bottom: the gift is centred in what is left, and sized to it. */
const aboveTag = (reserve: number) => (_width: number, height: number): Framing => {
  const band = Math.max(120, height - reserve - NAV)
  return { x: 0.5, y: (NAV + band * 0.52) / height, tall: Math.min(0.5, Math.max(0.14, (band * 0.7) / height)), wide: 0.86 }
}
/** Without word from the page: beside the tag from 1080 px wide, as the page's own layout switches, and only on a wide canvas. */
const byWidth = (width: number, height: number): Framing => (width >= 1080 && width > height ? beside() : above())

/** The live studio for the landing page: the day set and the wrapped box, tied and untouched, turning slowly, with a sprig of fir and a bauble beside it. */
export default function LandingStage(p: {
  onReady?(): void
  /** Which layout the page is in. The page knows its own breakpoint; left out, 1080 px is assumed. */
  layout?: LandingLayout
  /** In the `above` layout: how many px of the canvas's bottom the tag covers. The gift keeps clear of them. */
  reserveBottom?: number
}) {
  const reserve = p.layout === 'above' && p.reserveBottom ? Math.round(p.reserveBottom) : 0
  const framing = useMemo(() => (reserve ? aboveTag(reserve) : p.layout === 'beside' ? beside : p.layout === 'above' ? above : byWidth), [reserve, p.layout])
  const low = useMemo(() => getQualityTier() === 'low', [])
  const still = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  return (
    <Stage set="day" dim={0} festive="hero" framing={framing}>
      <Turntable turning>
        <Box role="spectator" look="bone-cinnabar" interactive={false} onPull={nothing} onPeel={nothing} onRevealDone={nothing} />
      </Turntable>
      <TagTwine low={low} still={still} />
      <Drawn then={p.onReady} />
    </Stage>
  )
}
