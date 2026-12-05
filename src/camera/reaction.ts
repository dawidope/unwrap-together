/** The reactions API refuses a frame whose data URL is longer than this, and a clip longer than MAX_REACTION_FRAMES. */
export const MAX_REACTION_FRAME_CHARS = 60_000
export const MAX_REACTION_FRAMES = 24

const QUALITIES = [0.6, 0.45, 0.3]

/** The last few seconds of the recipient's face, as JPEG data URLs. It lives in memory only. */
export class ReactionBuffer {
  private readonly size: number
  private readonly ring: string[] = []
  private next = 0

  constructor(fps = 8, seconds = 3) {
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

/** `count` frames spread evenly from the first to the last, each with its position in the clip. */
export function sampleEvenly(frames: readonly string[], count: number): { index: number; frame: string }[] {
  if (frames.length <= count) return frames.map((frame, index) => ({ index, frame }))
  return Array.from({ length: count }, (_, i) => {
    const index = Math.round((i * (frames.length - 1)) / (count - 1))
    return { index, frame: frames[index] }
  })
}

/** A JPEG data URL short enough for the reactions API, stepping the quality down if it must; null if it never fits. */
export function encodeFrame(canvas: { toDataURL(type: string, quality: number): string }): string | null {
  for (const q of QUALITIES) {
    const url = canvas.toDataURL('image/jpeg', q)
    if (url.length <= MAX_REACTION_FRAME_CHARS) return url
  }
  return null
}

/**
 * Pushes frames from a playing camera `video` (the one `startFlipbook` returns) into `buffer` until stopped.
 * Frames are never mirrored and never leave the device from here.
 */
export function startReactionCapture(
  video: HTMLVideoElement,
  buffer: ReactionBuffer,
  o: { fps?: number; width?: number } = {},
): { stop(): void } {
  const fps = o.fps ?? 8
  const width = o.width ?? 240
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
