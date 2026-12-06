import { MAX_FRAMES_PER_SEC } from '../../shared/rules'
import type { RoomConnection } from '../net/socket'
import { FALLBACK_FPS, FALLBACK_TARGET_BYTES, flipbookMaySend, nextQuality } from './rtcLogic'

/** Kept under the server's MAX_FRAME_BYTES with room to spare; a frame that cannot fit is skipped. */
const MAX_SEND_BYTES = 60_000
const START_QUALITY = 0.6

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))

export type FlipbookLine = Pick<RoomConnection, 'sendFrame'> & { buffered?(): number }

/**
 * Relays a playing camera `video` to the room as a flipbook: one small JPEG every 1000/fps ms, its
 * quality stepped to keep each frame near a size the line can carry. Frames are never mirrored;
 * `onFrame` gets exactly what was sent. The camera itself belongs to the caller and is left running.
 * While `voice()` says the voice is being sent on the same line, a frame goes only once the line has
 * caught up, and only if it leaves the voice room (see flipbookMaySend): on a weak uplink the picture
 * slows down, not the voice, and no queue of pictures builds up ahead of it.
 */
export function sendFlipbook(
  video: HTMLVideoElement,
  conn: FlipbookLine,
  o: { width?: number; fps?: number; onFrame?: (jpeg: Blob) => void; voice?: () => boolean } = {},
): { stop(): void } {
  const width = o.width ?? 320
  // The room drops a sender's frames past MAX_FRAMES_PER_SEC a second; timers jitter, so stay a frame under it.
  const fps = Math.max(1, Math.min(o.fps ?? FALLBACK_FPS, MAX_FRAMES_PER_SEC - 1))
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  let quality = START_QUALITY
  /** The last frame's size: what the next one will likely take. */
  let lastBytes = FALLBACK_TARGET_BYTES
  let busy = false
  let stopped = false

  async function tick() {
    if (busy || stopped || !ctx || !video.videoWidth || video.readyState < 2) return
    const voice = o.voice?.() ?? false
    if (!flipbookMaySend(conn.buffered?.() ?? 0, lastBytes, voice)) {
      quality = nextQuality(quality, 0, { congested: true })
      return
    }
    busy = true
    try {
      const height = Math.round((width * video.videoHeight) / video.videoWidth)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      ctx.drawImage(video, 0, 0, width, height)
      const blob = await toJpeg(canvas, quality)
      if (!blob) return
      quality = nextQuality(quality, blob.size)
      lastBytes = blob.size
      if (blob.size > MAX_SEND_BYTES || stopped) return
      // The voice kept coming while the frame was made: it must still fit beside what waits now.
      if (voice && !flipbookMaySend(conn.buffered?.() ?? 0, blob.size, true)) return
      conn.sendFrame(await blob.arrayBuffer())
      o.onFrame?.(blob)
    } finally {
      busy = false
    }
  }

  const timer = setInterval(() => void tick(), 1000 / fps)
  return {
    stop() {
      stopped = true
      clearInterval(timer)
    },
  }
}
