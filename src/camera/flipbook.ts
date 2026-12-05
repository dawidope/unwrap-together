import { MAX_FRAMES_PER_SEC } from '../../shared/rules'
import type { RoomConnection } from '../net/socket'

/** Kept under the server's MAX_FRAME_BYTES with room to spare; a frame that cannot fit is skipped. */
const MAX_SEND_BYTES = 60_000
const QUALITY = 0.6
const QUALITY_RETRY = 0.45

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))

/**
 * Turns the front camera on and relays it to the room as a stepped flipbook: one small JPEG every 1000/fps ms.
 * Resolves to null when there is no camera or permission is refused. Sent frames are never mirrored;
 * `onFrame` receives exactly what was sent, for the local chip (mirror that one in CSS).
 */
export async function startFlipbook(
  conn: Pick<RoomConnection, 'sendFrame'>,
  o: { width?: number; fps?: number; onFrame?: (jpeg: Blob) => void } = {},
): Promise<{ stop(): void; video: HTMLVideoElement } | null> {
  const width = o.width ?? 320
  const fps = Math.min(o.fps ?? 4, MAX_FRAMES_PER_SEC)

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    })
  } catch {
    return null
  }

  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  void video.play().catch(() => { /* frames start once the page lets it play */ })

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  let busy = false
  let stopped = false

  async function tick() {
    if (busy || stopped || !ctx || !video.videoWidth || video.readyState < 2) return
    busy = true
    try {
      const height = Math.round((width * video.videoHeight) / video.videoWidth)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      ctx.drawImage(video, 0, 0, width, height)
      let blob = await toJpeg(canvas, QUALITY)
      if (blob && blob.size > MAX_SEND_BYTES) blob = await toJpeg(canvas, QUALITY_RETRY)
      if (!blob || blob.size > MAX_SEND_BYTES) return
      const bytes = await blob.arrayBuffer()
      if (stopped) return
      conn.sendFrame(bytes)
      o.onFrame?.(blob)
    } finally {
      busy = false
    }
  }

  const timer = setInterval(() => void tick(), 1000 / fps)

  return {
    video,
    stop() {
      stopped = true
      clearInterval(timer)
      for (const track of stream.getTracks()) track.stop()
      video.srcObject = null
    },
  }
}
