import { encodeGif, type RgbaFrame } from './gif'

/** How the reaction clip plays (`ReactionPlayer`, and the GIF made of it): each frame this long… */
export const CLIP_FRAME_MS = 1000 / 8
/** …and the last one held this long before it starts again. */
export const CLIP_HOLD_MS = 1000

/**
 * The delay of each of `count` frames in the GIF, in ms. GIF counts in 10 ms steps, so 125 ms
 * becomes 130, 120, 130, … (each frame ends where 125 ms steps would end it, no drift); the
 * last frame is the hold.
 */
export function clipDelays(count: number): number[] {
  const end = (i: number) => 10 * Math.round((i * CLIP_FRAME_MS) / 10)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? CLIP_HOLD_MS : end(i + 1) - end(i)))
}

/** The clip as an animated GIF that loops for ever, timed as it plays on the page. */
export function gifFromFrames(frames: readonly RgbaFrame[]): Blob {
  return new Blob([encodeGif(frames, clipDelays(frames.length))], { type: 'image/gif' })
}

async function load(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}

/**
 * The pixels of each frame (JPEG data URLs), all at the size of the first. A frame of another
 * shape (the camera turned mid-clip) is cropped to fill, not stretched.
 */
async function decodeFrames(urls: readonly string[]): Promise<RgbaFrame[]> {
  const images = await Promise.all(urls.map(load))
  const width = images[0]?.naturalWidth ?? 0
  const height = images[0]?.naturalHeight ?? 0
  if (!width || !height) throw new Error('The clip could not be read.')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('The clip could not be read.')
  try {
    return images.map((img) => {
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight)
      const sw = width / scale
      const sh = height / scale
      ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, width, height)
      return { width, height, data: ctx.getImageData(0, 0, width, height).data }
    })
  } finally {
    canvas.width = canvas.height = 0
  }
}

/** The reaction clip (JPEG data URLs) as an animated GIF, made on this device. */
export async function reactionGif(frames: readonly string[]): Promise<Blob> {
  if (!frames.length) throw new Error('There is no clip.')
  return gifFromFrames(await decodeFrames(frames))
}
