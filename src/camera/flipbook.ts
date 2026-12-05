import { MAX_FRAMES_PER_SEC } from '../../shared/rules'
import type { RoomConnection } from '../net/socket'
import { FALLBACK_FPS, nextQuality } from './rtcLogic'
import { VIDEO } from './media'

/** Kept under the server's MAX_FRAME_BYTES with room to spare; a frame that cannot fit is skipped. */
const MAX_SEND_BYTES = 60_000
const START_QUALITY = 0.6
/** More than this still waiting in the socket: the line is not keeping up, so skip a frame and send smaller ones. */
const CONGESTED_BYTES = 48_000

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))

export type FlipbookLine = Pick<RoomConnection, 'sendFrame'> & { buffered?(): number }

/**
 * Relays a playing camera `video` to the room as a flipbook: one small JPEG every 1000/fps ms, its
 * quality stepped to keep each frame near a size the line can carry. Frames are never mirrored;
 * `onFrame` gets exactly what was sent. The camera itself belongs to the caller and is left running.
 */
export function sendFlipbook(
  video: HTMLVideoElement,
  conn: FlipbookLine,
  o: { width?: number; fps?: number; onFrame?: (jpeg: Blob) => void } = {},
): { stop(): void } {
  const width = o.width ?? 320
  // The room drops a sender's frames past MAX_FRAMES_PER_SEC a second; timers jitter, so stay a frame under it.
  const fps = Math.max(1, Math.min(o.fps ?? FALLBACK_FPS, MAX_FRAMES_PER_SEC - 1))
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  let quality = START_QUALITY
  let busy = false
  let stopped = false

  async function tick() {
    if (busy || stopped || !ctx || !video.videoWidth || video.readyState < 2) return
    const congested = (conn.buffered?.() ?? 0) > CONGESTED_BYTES
    if (congested) {
      quality = nextQuality(quality, 0, { congested })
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
      if (blob.size > MAX_SEND_BYTES || stopped) return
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

/**
 * The flipbook on its own camera: turns the front camera on and relays it. Resolves to null when there
 * is no camera or permission is refused. `stop()` also turns the camera off.
 */
export async function startFlipbook(
  conn: FlipbookLine,
  o: { width?: number; fps?: number; onFrame?: (jpeg: Blob) => void } = {},
): Promise<{ stop(): void; video: HTMLVideoElement } | null> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: false })
  } catch {
    return null
  }
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  void video.play().catch(() => { /* frames start once the page lets it play */ })
  const sending = sendFlipbook(video, conn, o)
  return {
    video,
    stop() {
      sending.stop()
      for (const track of stream.getTracks()) track.stop()
      video.srcObject = null
    },
  }
}
