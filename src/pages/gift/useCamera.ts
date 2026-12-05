import { useCallback, useEffect, useRef, useState } from 'react'
import type { Role } from '../../../shared/protocol'
import { startFlipbook } from '../../camera/flipbook'
import { ReactionBuffer, startReactionCapture } from '../../camera/reaction'
import { roomEvents } from '../../net/events'
import { useLive } from './liveStore'
import type { RoomLine } from './useGiftRoom'

/** A partner frame older than this is a stale face: take it down. */
const STALE_MS = 1500

export interface Camera {
  on: boolean
  denied: boolean
  /** The live camera, for the reaction clip; null while the camera is off. */
  video: HTMLVideoElement | null
  toggle(on: boolean): void
}

/**
 * The flipbook camera: off until asked, relayed through the room a few frames
 * a second, never stored. The frames themselves (this screen's and the
 * partner's) go to the live store, so a new frame renders the two chips and
 * nothing else.
 */
export function useCamera(line: RoomLine, partner: Role | null): Camera {
  const [on, setOn] = useState(false)
  const [denied, setDenied] = useState(false)
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const handle = useRef<{ stop(): void } | null>(null)
  /** Counts every change of mind, so a camera that opens late knows it is no longer wanted. */
  const ask = useRef(0)

  const toggle = useCallback(
    (next: boolean) => {
      const mineAsk = ++ask.current
      handle.current?.stop()
      handle.current = null
      useLive.setState({ mine: undefined })
      setVideo(null)
      setOn(next)
      if (!next) return
      void startFlipbook(line, { onFrame: (jpeg) => mineAsk === ask.current && useLive.setState({ mine: jpeg }) }).then((h) => {
        // Turned off, or the page left, while the browser was still asking.
        if (mineAsk !== ask.current) return h?.stop()
        if (!h) {
          setDenied(true)
          setOn(false)
          return
        }
        handle.current = h
        setVideo(h.video)
      })
    },
    [line],
  )

  useEffect(
    () => () => {
      ask.current++
      handle.current?.stop()
      handle.current = null
      useLive.setState({ mine: undefined })
    },
    [],
  )

  useEffect(() => {
    if (!partner) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = roomEvents.on((e) => {
      if (e.t !== 'frame' || e.role !== partner) return
      useLive.setState({ theirs: e.jpeg })
      clearTimeout(timer)
      timer = setTimeout(() => useLive.setState({ theirs: undefined }), STALE_MS)
    })
    return () => {
      off()
      clearTimeout(timer)
      useLive.setState({ theirs: undefined })
    }
  }, [partner])

  return { on, denied, video, toggle }
}

/** Seconds of face kept after the lights come up on the gift. */
const AFTER_REVEAL_MS = 3000

/**
 * The recipient's reaction clip: the last three seconds of their camera, kept
 * in memory on this device only, from the moment the opening starts until
 * three seconds after the gift is in the light. `frames` is set once, when
 * recording stops, and only if there is anything to show; `discard` empties it.
 */
export function useReactionClip(o: {
  /** Only the recipient is recorded, and only during an opening they are part of. */
  enabled: boolean
  video: HTMLVideoElement | null
  /** The opening is under way (phase `open` or later). */
  opening: boolean
  /** The gift is in the light. */
  lit: boolean
}): { frames: string[] | null; discard(): void } {
  const buffer = useRef<ReactionBuffer>(null)
  buffer.current ??= new ReactionBuffer()
  const [stopped, setStopped] = useState(false)
  const [frames, setFrames] = useState<string[] | null>(null)

  const recording = o.enabled && o.opening && !stopped && o.video !== null
  useEffect(() => {
    if (!recording || !o.video) return
    const capture = startReactionCapture(o.video, buffer.current!)
    return () => capture.stop()
  }, [recording, o.video])

  useEffect(() => {
    if (!o.enabled || !o.lit || stopped) return
    const timer = setTimeout(() => {
      setStopped(true)
      const kept = buffer.current!.frames()
      if (kept.length > 0) setFrames(kept)
    }, AFTER_REVEAL_MS)
    return () => clearTimeout(timer)
  }, [o.enabled, o.lit, stopped])

  const discard = useCallback(() => {
    buffer.current?.clear()
    // Emptied, not unset: the strip stays up to say what happened, holding nothing.
    setFrames([])
  }, [])

  return { frames, discard }
}
