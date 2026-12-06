import { CLIP_FRAME_MS, CLIP_HOLD_MS, GIF_MAX_WIDTH } from './clipTiming'
import { encodeGif, type RgbaFrame } from './gif'

/**
 * The delay of each of `count` frames in the GIF, in ms. GIF counts in 10 ms steps: a frame time
 * that is not a whole number of them is rounded so that each frame ends where it should (no
 * drift); the last frame is the hold.
 */
export function clipDelays(count: number): number[] {
  const end = (i: number) => 10 * Math.round((i * CLIP_FRAME_MS) / 10)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? CLIP_HOLD_MS : end(i + 1) - end(i)))
}

/** The clip as an animated GIF that loops for ever, timed as it plays on the page (encoded right here). */
export function gifFromFrames(frames: readonly RgbaFrame[]): Blob {
  return new Blob([encodeGif(frames, clipDelays(frames.length))], { type: 'image/gif' })
}

/**
 * `encodeGif` in a worker, so the page's thread (and the 3D scene on it) never stops for the
 * encoding. Where there is no worker, or it fails (no module workers, an old browser), it is
 * encoded here after all. The frames are copied to the worker, not handed over, for that case.
 */
export function encodeAside(frames: readonly RgbaFrame[], delays: readonly number[]): Promise<Uint8Array<ArrayBuffer>> {
  const here = () => encodeGif(frames, delays)
  if (typeof Worker !== 'function') return new Promise((resolve) => resolve(here()))
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./gifWorker.ts', import.meta.url), { type: 'module' })
    } catch {
      resolve(here())
      return
    }
    const done = (bytes: Uint8Array<ArrayBuffer> | null) => {
      worker.terminate()
      try {
        resolve(bytes ?? here())
      } catch (e) {
        reject(e)
      }
    }
    worker.onmessage = (e: MessageEvent<Uint8Array<ArrayBuffer> | null>) => done(e.data instanceof Uint8Array ? e.data : null)
    worker.onerror = (e) => {
      e.preventDefault()
      done(null)
    }
    worker.onmessageerror = () => done(null)
    worker.postMessage({ frames, delays })
  })
}

async function load(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}

/** A moment for the page between two frames' worth of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** The GIF's size for a clip whose first frame is `width` x `height`: as it is, or scaled down to GIF_MAX_WIDTH wide. */
export function gifSize(width: number, height: number): { width: number; height: number } {
  if (width <= GIF_MAX_WIDTH) return { width, height }
  return { width: GIF_MAX_WIDTH, height: Math.max(1, Math.round((height * GIF_MAX_WIDTH) / width)) }
}

/**
 * The pixels of each frame (JPEG data URLs), all at the size of the first (at most GIF_MAX_WIDTH wide). A frame of another
 * shape (the camera turned mid-clip) is cropped to fill, not stretched. The JPEGs are decoded off
 * the page's thread; reading their pixels is a short step per frame, with a breath between them.
 */
async function decodeFrames(urls: readonly string[]): Promise<RgbaFrame[]> {
  const images = await Promise.all(urls.map(load))
  if (!images[0]?.naturalWidth || !images[0].naturalHeight) throw new Error('The clip could not be read.')
  const { width, height } = gifSize(images[0].naturalWidth, images[0].naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('The clip could not be read.')
  const frames: RgbaFrame[] = []
  try {
    for (const img of images) {
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight)
      const sw = width / scale
      const sh = height / scale
      ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, width, height)
      frames.push({ width, height, data: ctx.getImageData(0, 0, width, height).data })
      await breathe()
    }
  } finally {
    canvas.width = canvas.height = 0
  }
  return frames
}

/** The reaction clip (JPEG data URLs) as an animated GIF, made on this device without holding up the page. */
export async function reactionGif(frames: readonly string[]): Promise<Blob> {
  if (!frames.length) throw new Error('There is no clip.')
  const pixels = await decodeFrames(frames)
  return new Blob([await encodeAside(pixels, clipDelays(pixels.length))], { type: 'image/gif' })
}
