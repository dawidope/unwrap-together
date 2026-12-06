import { encodeGif, type RgbaFrame } from './gif'

// The reaction GIF, encoded off the page's thread so the 3D scene keeps moving (see `encodeAside`).
// Answers with the bytes, or null if it could not; the page then encodes it itself.
self.onmessage = (e: MessageEvent<{ frames: RgbaFrame[]; delays: number[] }>) => {
  let bytes: Uint8Array<ArrayBuffer> | null = null
  try {
    bytes = encodeGif(e.data.frames, e.data.delays)
  } catch {
    // null: the page tries on its own thread, and reports the error from there.
  }
  self.postMessage(bytes, bytes ? { transfer: [bytes.buffer] } : undefined)
}
