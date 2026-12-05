import { useEffect, useMemo, useRef, useState } from 'react'
import type { Mode, Phase } from '../../../shared/protocol'
import { BURST_DOLLY, PINATA_CAMERA_TARGET } from '../../scene/pinata/Pinata'
import { resetTimeScale } from '../../scene/slowmo'
import { BOX_CAMERA_TARGET } from '../../scene/box/layout'
import { sceneTheme } from '../../scene/theme'

export type Vec3 = [number, number, number]

/** Where the camera looks on a revisit until the print says how it wants to be framed. */
const PRINT_TARGET: Vec3 = [0, 0.75, -0.22]

/** Where the camera should go to read the gift: the Stage's target and dolly; `snap` cuts instead of easing. */
export interface RevealView { target: Vec3; dolly: number; snap: boolean }

/** How long the curtain takes to come down before the set is changed behind it, in ms. */
const CURTAIN_MS = 260

/** The moments of the climax, as the scene reports them. */
export interface Beats {
  /** The star burst or the lid popped: the letterbox is in, the HUD is gone. */
  climax: boolean
  /** Time runs at a tenth. */
  slow: boolean
  /** The gift is in the light. */
  lit: boolean
  /** The gift has come to rest. */
  done: boolean
}

const NO_BEATS: Beats = { climax: false, slow: false, lit: false, done: false }

/** What the scene content calls as its beats happen; stable for the whole visit. */
export interface BeatCalls {
  climax(): void
  slowMo(active: boolean): void
  /** The scene asks for the camera to go over to the gift. */
  revealCamera(view: RevealView): void
  lightsUp(): void
  done(): void
}

/**
 * Drives the page's one Stage from the room's phase and the scene's beats.
 *
 * - lobby: the day set, lights up.
 * - together / open: lights down; the piñata plays on the evening set, the box stays on the day set.
 * - climax: the camera pushes in for the slow motion and stays in.
 * - reveal: the camera goes over to the gift when the scene asks (eased inside the Stage's frame
 *   loop, or cut with reduced motion), then the lights come back up.
 * - a revisit: the day set, the print in the light.
 *
 * The Stage cannot fade from one set to the other, so a change of set happens
 * behind a short curtain (`curtain` is true while it is down).
 */
export function useStageDriver(o: { mode: Mode; phase: Phase; live: boolean }) {
  const [beats, setBeats] = useState<Beats>(NO_BEATS)
  const [pushed, setPushed] = useState(false)
  const [view, setView] = useState<RevealView | null>(null)

  const opening = o.live && (o.phase === 'together' || o.phase === 'open')
  const revealing = o.live && (o.phase === 'reveal' || o.phase === 'opened')

  // The scene content lives exactly as long as this driver (one Stage, one content, per visit), so
  // there is no beat to undo while the page is up. Leaving in mid slow motion must not leave time
  // slowed for the next page: Pinata does not put it back itself.
  useEffect(() => () => resetTimeScale(), [])

  const calls = useMemo<BeatCalls>(
    () => ({
      climax: () => setBeats((b) => (b.climax ? b : { ...b, climax: true })),
      slowMo: (active) => {
        if (active) setPushed(true)
        setBeats((b) => ({ ...b, climax: true, slow: active }))
      },
      revealCamera: (v) => setView(v),
      lightsUp: () => setBeats((b) => ({ ...b, climax: true, slow: false, lit: true })),
      done: () => setBeats((b) => ({ ...b, climax: true, slow: false, lit: true, done: true })),
    }),
    [],
  )

  const wanted: 'day' | 'evening' = o.live && o.mode === 'pinata' && o.phase !== 'lobby' ? 'evening' : 'day'
  const { set, curtain } = useCurtain(wanted)

  const dim = opening || (revealing && !beats.lit) ? 1 : 0
  const base = !o.live ? PRINT_TARGET : o.mode === 'pinata' ? PINATA_CAMERA_TARGET : BOX_CAMERA_TARGET
  const aim = view?.target ?? base
  const held = pushed ? BURST_DOLLY : 1
  // Reduced motion cuts to the gift. The Stage always eases its dolly, so that stays put
  // unless the gift would not fit at this distance. (A revisit starts on the gift: nothing to hold.)
  const dolly = view && (!view.snap || view.dolly > held || !o.live) ? view.dolly : held
  const ease = view?.snap ? 0 : sceneTheme.dollySeconds

  return { set, dim, dolly, aim, ease, curtain, beats, calls, opening, revealing }
}

/** Changes the set behind a curtain: down, swap, up. The first set is simply there. */
function useCurtain(wanted: 'day' | 'evening'): { set: 'day' | 'evening'; curtain: boolean } {
  const [set, setSet] = useState(wanted)
  const [curtain, setCurtain] = useState(false)
  const shown = useRef(wanted)

  useEffect(() => {
    if (wanted === shown.current) return
    setCurtain(true)
    let up: ReturnType<typeof setTimeout> | undefined
    const swap = setTimeout(() => {
      shown.current = wanted
      setSet(wanted)
      // A moment for the backdrop to be redrawn before it is seen again.
      up = setTimeout(() => setCurtain(false), 90)
    }, CURTAIN_MS)
    return () => {
      clearTimeout(swap)
      clearTimeout(up)
      if (shown.current === wanted) setCurtain(false)
    }
  }, [wanted])

  return { set, curtain }
}
