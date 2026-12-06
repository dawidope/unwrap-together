import { MAX_REACTION_FRAMES, MAX_REACTION_FRAME_CHARS } from '../../shared/rules'
import { CLIP_FPS, CLIP_SECONDS } from '../lib/clipTiming'

/** The reactions API refuses a frame whose data URL is longer than MAX_REACTION_FRAME_CHARS, and a clip longer than MAX_REACTION_FRAMES. */
export { MAX_REACTION_FRAMES, MAX_REACTION_FRAME_CHARS }

/** JPEG qualities, best first: a frame steps down only if its data URL would not fit. */
export const REACTION_QUALITIES: readonly number[] = [0.8, 0.68, 0.55]
/** Frame width where the tier does not say (see `callProfile`). */
export const REACTION_WIDTH = 480

/** The last few seconds of the recipient's face, as JPEG data URLs. It lives in memory only. */
export class ReactionBuffer {
  private readonly size: number
  private readonly ring: string[] = []
  private next = 0

  constructor(fps = CLIP_FPS, seconds = CLIP_SECONDS) {
    this.size = Math.max(1, Math.min(MAX_REACTION_FRAMES, Math.round(fps * seconds)))
  }

  push(dataUrl: string): void {
    if (this.ring.length < this.size) {
      this.ring.push(dataUrl)
    } else {
      this.ring[this.next] = dataUrl
      this.next = (this.next + 1) % this.size
    }
  }

  /** Oldest first. */
  frames(): string[] {
    return [...this.ring.slice(this.next), ...this.ring.slice(0, this.next)]
  }

  clear(): void {
    this.ring.length = 0
    this.next = 0
  }
}

/** A JPEG data URL short enough for the reactions API, stepping the quality down if it must; null if it never fits. */
export function encodeFrame(canvas: { toDataURL(type: string, quality: number): string }): string | null {
  for (const q of REACTION_QUALITIES) {
    const url = canvas.toDataURL('image/jpeg', q)
    if (url.length <= MAX_REACTION_FRAME_CHARS) return url
  }
  return null
}

/**
 * Pushes frames from a playing camera `video` (this device's own camera) into `buffer` until stopped.
 * Frames are never mirrored and never leave the device from here.
 */
export function startReactionCapture(
  video: HTMLVideoElement,
  buffer: ReactionBuffer,
  o: { fps?: number; width?: number } = {},
): { stop(): void } {
  const fps = o.fps ?? CLIP_FPS
  const width = o.width ?? REACTION_WIDTH
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const timer = setInterval(() => {
    if (!ctx || !video.videoWidth || video.readyState < 2) return
    const height = Math.round((width * video.videoHeight) / video.videoWidth)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    ctx.drawImage(video, 0, 0, width, height)
    const url = encodeFrame(canvas)
    if (url) buffer.push(url)
  }, 1000 / fps)
  return { stop: () => clearInterval(timer) }
}
