import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeGif, quantize, type RgbaFrame } from './gif'
import { CLIP_FRAME_MS, CLIP_HOLD_MS } from './clipTiming'
import { clipDelays, encodeAside, gifFromFrames, gifSize } from './reactionGif'

// ── A small GIF reader, to check what the encoder wrote ──

interface GifFrame { delayCs: number; disposal: number; width: number; height: number; indices: Uint8Array }
interface Gif { signature: string; width: number; height: number; palette: Uint8Array; loop: number | null; frames: GifFrame[] }

/** LZW-decodes one frame's image data (the sub-blocks joined). Throws on anything malformed. */
function unlzw(data: Uint8Array, min: number, pixels: number): Uint8Array {
  const clear = 1 << min
  const end = clear + 1
  const prefix = new Int32Array(4096).fill(-1)
  const suffix = new Uint8Array(4096)
  const length = new Int32Array(4096)
  for (let i = 0; i < clear; i++) { suffix[i] = i; length[i] = 1 }
  const first = (c: number) => { while (prefix[c] >= 0) c = prefix[c]; return suffix[c] }
  const out = new Uint8Array(pixels)
  let o = 0
  const write = (c: number) => {
    const n = length[c]
    if (o + n > pixels) throw new Error('more pixels than the frame holds')
    for (let i = n - 1, x = c; i >= 0; i--, x = prefix[x]) out[o + i] = suffix[x]
    o += n
  }
  let size = min + 1
  let next = end + 1
  let prev = -1
  let pos = 0
  let ended = false
  while (pos + size <= data.length * 8) {
    let code = 0
    for (let i = 0; i < size; i++, pos++) code |= ((data[pos >> 3] >> (pos & 7)) & 1) << i
    if (code === clear) { size = min + 1; next = end + 1; prev = -1; continue }
    if (code === end) { ended = true; break }
    if (prev < 0) {
      if (code >= clear) throw new Error(`first code after a clear is not a colour: ${code}`)
      write(code)
    } else if (code < next) {
      write(code)
      if (next < 4096) { prefix[next] = prev; suffix[next] = first(code); length[next] = length[prev] + 1; next++ }
    } else if (code === next && next < 4096) {
      prefix[next] = prev; suffix[next] = first(prev); length[next] = length[prev] + 1; next++
      write(code)
    } else {
      throw new Error(`code ${code} not in the table (next ${next})`)
    }
    prev = code
    if (next === 1 << size && size < 12) size++
  }
  if (!ended) throw new Error('no end code')
  if (o !== pixels) throw new Error(`${o} pixels for a frame of ${pixels}`)
  return out
}

function readGif(b: Uint8Array): Gif {
  let p = 0
  const u16 = () => { const v = b[p] | (b[p + 1] << 8); p += 2; return v }
  const blocks = () => {
    const parts: number[] = []
    for (let n = b[p++]; n; n = b[p++]) { parts.push(...b.subarray(p, p + n)); p += n }
    return Uint8Array.from(parts)
  }
  const signature = String.fromCharCode(...b.subarray(0, 6))
  p = 6
  const width = u16()
  const height = u16()
  const packed = b[p]
  p += 3
  let palette = new Uint8Array(0)
  if (packed & 0x80) {
    const n = 2 << (packed & 7)
    palette = b.slice(p, p + n * 3)
    p += n * 3
  }
  let loop: number | null = null
  let gce: { delayCs: number; disposal: number } | null = null
  const frames: GifFrame[] = []
  for (;;) {
    if (p >= b.length) throw new Error('no trailer')
    const t = b[p++]
    if (t === 0x3b) break
    if (t === 0x21) {
      const label = b[p++]
      const data = blocks()
      if (label === 0xf9) gce = { disposal: (data[0] >> 2) & 7, delayCs: data[1] | (data[2] << 8) }
      if (label === 0xff && String.fromCharCode(...data.subarray(0, 11)) === 'NETSCAPE2.0') loop = data[12] | (data[13] << 8)
    } else if (t === 0x2c) {
      p += 4
      const w = u16()
      const h = u16()
      if (b[p++] & 0x80) throw new Error('unexpected local colour table')
      const min = b[p++]
      if (!gce) throw new Error('a frame without a graphic control extension')
      frames.push({ ...gce, width: w, height: h, indices: unlzw(blocks(), min, w * h) })
      gce = null
    } else {
      throw new Error(`unknown block 0x${t.toString(16)} at ${p - 1}`)
    }
  }
  if (p !== b.length) throw new Error('bytes after the trailer')
  return { signature, width, height, palette, loop, frames }
}

// ── frames to encode ──

function frame(width: number, height: number, colour: (x: number, y: number) => [number, number, number]): RgbaFrame {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colour(x, y)
      data.set([r, g, b, 255], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

/** Deterministic noise, so the big frames are the same on every run. */
function noise(seed: number) {
  let s = seed >>> 0
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32)
}

/** A face-sized clip frame: a gradient with grain, so the LZW table fills and starts over many times. */
const clipFrame = (i: number) => {
  const rnd = noise(i + 1)
  return frame(240, 180, (x, y) => [
    Math.min(255, x + i * 3 + rnd() * 24),
    Math.min(255, y + 40 + rnd() * 24),
    Math.min(255, ((x + y) >> 1) + rnd() * 24),
  ])
}

const colourOf = (gif: Gif, k: number) => [gif.palette[k * 3], gif.palette[k * 3 + 1], gif.palette[k * 3 + 2]]

describe('clipDelays', () => {
  it('times the GIF as the page plays the clip: 100 ms a frame, the last held 1 s', () => {
    expect(CLIP_FRAME_MS).toBe(100)
    expect(CLIP_HOLD_MS).toBe(1000)
    const d = clipDelays(30)
    expect(d).toHaveLength(30)
    expect(d.at(-1)).toBe(1000)
    // No drift: every frame ends within 5 ms of where the page's steps end it.
    let t = 0
    d.slice(0, -1).forEach((ms, i) => {
      t += ms
      expect(ms % 10).toBe(0)
      expect(Math.abs(t - (i + 1) * CLIP_FRAME_MS)).toBeLessThanOrEqual(5)
    })
    expect(clipDelays(1)).toEqual([1000])
    expect(clipDelays(0)).toEqual([])
  })
})

describe('gifFromFrames', () => {
  it('is an image/gif Blob, GIF89a, one frame per input frame with the clip’s delays, looping for ever', async () => {
    const frames = Array.from({ length: 24 }, (_, i) => clipFrame(i))
    const blob = gifFromFrames(frames)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('image/gif')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a')

    const gif = readGif(bytes)
    expect(gif.signature).toBe('GIF89a')
    expect([gif.width, gif.height]).toEqual([240, 180])
    expect(gif.loop).toBe(0)
    expect(gif.frames).toHaveLength(24)
    expect(gif.frames.map((f) => f.delayCs * 10)).toEqual(clipDelays(24))
    expect(gif.frames.every((f) => f.width === 240 && f.height === 180 && f.disposal === 1)).toBe(true)

    // What the reader decodes is exactly what the quantizer chose for each pixel.
    const { indices } = quantize(frames)
    gif.frames.forEach((f, i) => expect(f.indices).toEqual(indices[i]))

    // And it looks like the clip: close on average, never far off.
    let err = 0, worst = 0
    frames.forEach((fr, i) => {
      for (let px = 0; px < 240 * 180; px++) {
        const c = colourOf(gif, gif.frames[i].indices[px])
        for (let ch = 0; ch < 3; ch++) {
          const e = Math.abs(c[ch] - fr.data[px * 4 + ch])
          err += e
          worst = Math.max(worst, e)
        }
      }
    })
    // (This grain is harsher than a camera's: about 5 on average here, 29 at worst.)
    expect(err / (24 * 240 * 180 * 3)).toBeLessThan(8)
    expect(worst).toBeLessThan(48)
  })

  it('keeps a frame of up to 256 colours exactly', () => {
    // 200 colours, each in a 5-bit bin of its own; the second frame has the same ones the other way round.
    const f = frame(20, 10, (x, y) => [x * 8, y * 24, 64])
    const two = frame(20, 10, (x, y) => [(19 - x) * 8, (9 - y) * 24, 64])
    const gif = readGif(encodeGif([f, two], [100, 1000]))
    expect(gif.frames.map((x) => x.delayCs)).toEqual([10, 100])
    ;[f, two].forEach((fr, i) => {
      for (let px = 0; px < 200; px++) expect(colourOf(gif, gif.frames[i].indices[px])).toEqual([...fr.data.subarray(px * 4, px * 4 + 3)])
    })
  })

  it('handles a single colour and a single pixel', () => {
    const gif = readGif(encodeGif([frame(1, 1, () => [12, 34, 56])], [1000]))
    expect(gif.frames).toHaveLength(1)
    expect(colourOf(gif, gif.frames[0].indices[0])).toEqual([12, 34, 56])
    const flat = readGif(encodeGif([frame(64, 64, () => [200, 10, 10])], [130]))
    expect(flat.frames[0].indices.every((k) => k === flat.frames[0].indices[0])).toBe(true)
    expect(colourOf(flat, flat.frames[0].indices[0])).toEqual([200, 10, 10])
  })

  it('refuses no frames, or frames of different sizes', () => {
    expect(() => gifFromFrames([])).toThrow()
    expect(() => encodeGif([frame(2, 2, () => [0, 0, 0]), frame(3, 2, () => [0, 0, 0])], [100, 100])).toThrow('same size')
  })
})

describe('encodeAside', () => {
  const frames = [frame(8, 4, (x, y) => [x * 30, y * 60, 90]), frame(8, 4, (x, y) => [200 - x * 20, y * 50, 10])]
  const delays = [130, 1000]
  const expected = encodeGif(frames, delays)

  interface Fake {
    onmessage: ((e: { data: unknown }) => void) | null
    onerror: ((e: { preventDefault(): void }) => void) | null
    url: URL
    options: WorkerOptions
    terminated: boolean
  }

  /** A stand-in for the module worker: `reply` decides what it answers. */
  const fakeWorker = (reply: (w: Fake, data: { frames: RgbaFrame[]; delays: number[] }) => void) => {
    const made: Fake[] = []
    class FakeWorker implements Fake {
      onmessage: ((e: { data: unknown }) => void) | null = null
      onerror: ((e: { preventDefault(): void }) => void) | null = null
      onmessageerror: (() => void) | null = null
      terminated = false
      constructor(readonly url: URL, readonly options: WorkerOptions) {
        made.push(this)
      }
      postMessage(data: { frames: RgbaFrame[]; delays: number[] }) {
        setTimeout(() => reply(this, data), 0)
      }
      terminate() {
        this.terminated = true
      }
    }
    vi.stubGlobal('Worker', FakeWorker)
    return made
  }
  afterEach(() => vi.unstubAllGlobals())

  it('encodes on this thread where there are no workers', async () => {
    expect(typeof Worker).toBe('undefined')
    await expect(encodeAside(frames, delays)).resolves.toEqual(expected)
  })

  it('takes the bytes the worker sends back, from the module worker beside it', async () => {
    const made = fakeWorker((w, data) => w.onmessage?.({ data: encodeGif(data.frames, data.delays) }))
    const bytes = await encodeAside(frames, delays)
    expect(bytes).toEqual(expected)
    expect(made).toHaveLength(1)
    expect(made[0].url.href).toMatch(/\/gifWorker\.ts$/)
    expect(made[0].options).toEqual({ type: 'module' })
    expect(made[0].terminated).toBe(true)
  })

  it.each([
    ['fails to start', (w: Fake) => w.onerror?.({ preventDefault: () => undefined })],
    ['answers null', (w: Fake) => w.onmessage?.({ data: null })],
  ])('encodes here after all when the worker %s', async (_, reply) => {
    const made = fakeWorker(reply)
    await expect(encodeAside(frames, delays)).resolves.toEqual(expected)
    expect(made[0].terminated).toBe(true)
  })

  it('encodes here when a worker cannot even be made', async () => {
    vi.stubGlobal('Worker', function NoWorker() {
      throw new Error('SecurityError')
    })
    await expect(encodeAside(frames, delays)).resolves.toEqual(expected)
  })

  it('rejects, rather than hanging, when the frames cannot be encoded anywhere', async () => {
    fakeWorker((w) => w.onmessage?.({ data: null }))
    await expect(encodeAside([frame(2, 2, () => [0, 0, 0]), frame(3, 2, () => [0, 0, 0])], [100, 100])).rejects.toThrow('same size')
  })
})

describe('gifSize', () => {
  it('keeps a small clip as it is and scales a 480 px one down to 360 wide, in proportion', () => {
    expect(gifSize(320, 240)).toEqual({ width: 320, height: 240 })
    expect(gifSize(360, 270)).toEqual({ width: 360, height: 270 })
    expect(gifSize(480, 360)).toEqual({ width: 360, height: 270 })
    expect(gifSize(480, 640)).toEqual({ width: 360, height: 480 })
  })
})
