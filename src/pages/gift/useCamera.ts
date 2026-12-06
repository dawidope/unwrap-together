import { useCallback, useEffect, useRef, useState } from 'react'
import { ReactionBuffer, startReactionCapture } from '../../camera/reaction'

/** Seconds of face kept after the lights come up on the gift. */
const AFTER_REVEAL_MS = 3000

/**
 * The recipient's reaction clip: the last three seconds of their own camera
 * (this device's, never the call's incoming picture), kept in memory on this
 * device only, from the moment the opening starts until three seconds after
 * the gift is in the light. `frames` is set once, when recording stops, and
 * only if there is anything to show; until then, from the moment the gift is
 * lit, `pending` says a clip is being kept. `discard` empties it.
 */
export function useReactionClip(o: {
  /** Only the recipient is recorded, and only during an opening they are part of. */
  enabled: boolean
  video: HTMLVideoElement | null
  /** The opening is under way (phase `open` or later). */
  opening: boolean
  /** The gift is in the light. */
  lit: boolean
  /** Frame width: each frame is a synchronous JPEG encode while the gift opens, so a low-tier phone takes smaller ones. */
  width: number
}): { frames: string[] | null; pending: boolean; discard(): void } {
  const buffer = useRef<ReactionBuffer>(null)
  buffer.current ??= new ReactionBuffer()
  const [stopped, setStopped] = useState(false)
  const [frames, setFrames] = useState<string[] | null>(null)
  // The camera was on at some point of the opening: there may be something to keep.
  const [started, setStarted] = useState(false)

  const recording = o.enabled && o.opening && !stopped && o.video !== null
  useEffect(() => {
    if (!recording || !o.video) return
    setStarted(true)
    const capture = startReactionCapture(o.video, buffer.current!, { width: o.width })
    return () => capture.stop()
  }, [recording, o.video, o.width])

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
    // Emptied, not unset: the tag goes on saying what happened to the clip, holding nothing of it.
    setFrames([])
  }, [])

  return { frames, pending: o.enabled && o.lit && !stopped && started, discard }
}
