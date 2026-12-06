import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { MathUtils } from 'three'
import { sfx } from '../../audio/sfx'
import { BOKEH_MAX, type DevelopEffect } from '../DevelopEffect'
import { tierSettings, type Tier } from '../quality'
import { sceneTheme, type SetId } from '../theme'
import { useEased } from '../useEased'
import { bokehDrive, bokehLevel, bulbGain, layoutBokeh, type BokehLight } from './bokeh'
import { Dressing } from './Dressing'
import { Snow } from './Snow'
import { Sparkles, type Shower } from './Sparkles'

type Vec3 = readonly [number, number, number]

/** Flakes in the air on the high tier; the low tier has `particleScale` of them. */
const FLAKES = 320
const SPARKLES = 72
/** How much each bulb's light swells and fades as it twinkles. */
const TWINKLE = 0.14
/** The sparkles rise round a point this far above where the camera looks: the print, or the open box. */
const SHOWER_LIFT = 0.2

/** `?festive=0` takes Christmas off every stage, to compare. */
export const festiveOff = (): boolean => new URLSearchParams(location.search).get('festive') === '0'

/**
 * Christmas in the studio, for a `<Stage>` to draw:
 *
 * - a string of fairy lights far out of focus on the backdrop, which comes on as the lights go down;
 * - snow drifting through the key light;
 * - fir, cones and baubles on the paper round the gift;
 * - sleigh bells as the lights go down, and a bell chord, a shower of sparkles and warmer lights
 *   when they come back up for the reveal.
 *
 * It reads the Stage's `dim` and nothing else: lights down is the opening, lights back up is the
 * reveal. `hero` is the landing page: the same dressing and lights, lighter snow,
 * and no sound.
 */
export function Festive(p: {
  hero: boolean
  set: SetId
  dim: number
  target: Vec3
  tier: Tier
  develop: DevelopEffect
  beamFrom: Vec3
}): JSX.Element {
  const { develop } = p
  const still = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const scale = tierSettings[p.tier].particleScale
  const bulbs = p.tier === 'high' ? BOKEH_MAX : 10

  const dim = useEased(MathUtils.clamp(p.dim, 0, 1), sceneTheme.dimSeconds)
  // The gift has been brought into the light: the string glows warmer from then on.
  const [revealed, setRevealed] = useState(false)
  const warm = useEased(revealed ? 1 : 0, 1.4)
  const level = useRef(1)
  const shower = useRef<Shower>({ age: -1, x: 0, y: 0, z: 0 })
  const target = useRef(p.target)
  target.current = p.target

  // Lights down: the opening starts. Lights back up: the reveal.
  const down = p.dim >= 0.5
  const was = useRef(down)
  useEffect(() => {
    if (down === was.current) return
    was.current = down
    if (p.hero) return
    if (down) {
      sfx.play('bells')
      setRevealed(false)
      return
    }
    sfx.play('reveal')
    setRevealed(true)
    if (!still) {
      const [x, y, z] = target.current
      shower.current = { age: 0, x, y: y + SHOWER_LIFT, z }
    }
  }, [down, p.hero, still])

  const lights = useRef({ list: [] as BokehLight[], width: 0, height: 0, set: '', dim: -1, warm: -1 })

  useFrame(({ size }) => {
    const d = dim.current
    // Against the green paper every flake shows, lit or not, so the snow is kept as quiet with the
    // lights up as it is with them down.
    level.current = MathUtils.lerp(0.66, sceneTheme.dimTo, d)

    const l = lights.current
    const resized = l.width !== size.width || l.height !== size.height
    if (resized) {
      l.list = layoutBokeh(size.width, size.height, bulbs, sceneTheme.reserved)
      l.width = size.width
      l.height = size.height
      const short = Math.min(size.width, size.height)
      let top = Infinity
      let bottom = -Infinity
      develop.bokehCount = l.list.length
      l.list.forEach((b, i) => {
        develop.bokehAt[i].set(b.x, b.y, b.r, b.phase)
        top = Math.min(top, b.y - b.r)
        bottom = Math.max(bottom, b.y + b.r)
      })
      develop.bokehBand.set((top * short) / size.height, (bottom * short) / size.height, still ? 0 : TWINKLE, 1)
    }

    // The tints change only while the lights are on their way up or down.
    if (!resized && l.set === p.set && l.dim === d && l.warm === warm.current) return
    l.set = p.set
    l.dim = d
    l.warm = warm.current
    const on = bokehLevel(d, warm.current, p.hero)
    const drive = bokehDrive(d)
    const w = warm.current
    for (let i = 0; i < BOKEH_MAX; i++) {
      const b = l.list[i]
      if (!b) {
        develop.bokehTint[i].set(0, 0, 0)
        continue
      }
      const g = bulbGain(b.rank, on) * drive
      develop.bokehTint[i].set(
        (b.tint[0] + (b.warm[0] - b.tint[0]) * w) * g,
        (b.tint[1] + (b.warm[1] - b.tint[1]) * w) * g,
        (b.tint[2] + (b.warm[2] - b.tint[2]) * w) * g,
      )
    }
  })

  // Without this layer the backdrop is plain paper again.
  useEffect(
    () => () => {
      develop.bokehBand.w = 0
      develop.bokehCount = 0
      lights.current.width = 0
    },
    [develop],
  )

  return (
    <>
      <Dressing detail={p.tier === 'high' ? 32 : 20} />
      <Snow
        count={Math.round(FLAKES * scale * (p.hero ? 0.6 : 1))}
        beamFrom={p.beamFrom}
        beamAt={[0, 0.7, 0]}
        level={level}
        still={still}
        low={p.tier === 'low'}
        reserved={sceneTheme.reserved}
      />
      {!p.hero && <Sparkles count={Math.round(SPARKLES * scale)} shower={shower} />}
    </>
  )
}
