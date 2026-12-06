/**
 * A small animated GIF (GIF89a) encoder: one palette of up to 256 colours shared by every frame
 * (median cut), no dithering, LZW image data, looping forever by default. Made for short clips
 * of a few dozen small frames, encoded on a phone in a fraction of a second.
 */

/** One frame of pixels as `getImageData` gives them: RGBA, row by row. Alpha is ignored. */
export interface RgbaFrame {
  width: number
  height: number
  data: Uint8ClampedArray | Uint8Array
}

// Colours are counted, and looked up, at 5 bits a channel: 32768 bins.
const BINS = 1 << 15
const binOf = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)

interface Box { from: number; to: number; axis: number; gain: number; split: number }

/**
 * A palette for all the frames together, at most `max` colours, as RGB triplets; and for every
 * pixel of every frame, the index of its colour in it.
 */
export function quantize(frames: readonly RgbaFrame[], max = 256): { palette: Uint8Array; indices: Uint8Array[] } {
  const count = new Float64Array(BINS)
  const sum = [new Float64Array(BINS), new Float64Array(BINS), new Float64Array(BINS)]
  for (const { data } of frames) {
    for (let i = 0; i < data.length; i += 4) {
      const bin = binOf(data[i], data[i + 1], data[i + 2])
      count[bin]++
      sum[0][bin] += data[i]
      sum[1][bin] += data[i + 1]
      sum[2][bin] += data[i + 2]
    }
  }
  // Each bin stands for the mean of the pixels that fell in it.
  const mean = sum.map((s) => s.map((v, bin) => (count[bin] ? v / count[bin] : 0)))
  const used: number[] = []
  for (let bin = 0; bin < BINS; bin++) if (count[bin]) used.push(bin)
  const bins = Int32Array.from(used)

  // Median cut, by variance: split the box whose best cut takes away the most squared error, until there are `max`.
  const measure = (from: number, to: number): Box => {
    let best: Box = { from, to, axis: 0, gain: 0, split: from }
    if (to - from < 2) return best
    for (let axis = 0; axis < 3; axis++) {
      const m = mean[axis]
      const part = bins.subarray(from, to).sort((a, b) => m[a] - m[b])
      let total = 0, totalW = 0
      for (const bin of part) { total += m[bin] * count[bin]; totalW += count[bin] }
      let left = 0, leftW = 0
      for (let i = 0; i < part.length - 1; i++) {
        left += m[part[i]] * count[part[i]]
        leftW += count[part[i]]
        const rightW = totalW - leftW
        // How much less squared error the two halves have than the whole (between-class variance).
        const gain = (left * left) / leftW + ((total - left) * (total - left)) / rightW - (total * total) / totalW
        if (gain > best.gain) best = { from, to, axis, gain, split: from + i + 1 }
      }
    }
    return best
  }
  const boxes: Box[] = bins.length ? [measure(0, bins.length)] : []
  while (boxes.length < max) {
    let at = -1
    for (let i = 0; i < boxes.length; i++) if (boxes[i].gain > 0 && (at < 0 || boxes[i].gain > boxes[at].gain)) at = i
    if (at < 0) break
    const { from, to, axis, split } = boxes[at]
    const m = mean[axis]
    bins.subarray(from, to).sort((a, b) => m[a] - m[b]) // `measure` left it sorted by its last axis
    boxes.splice(at, 1, measure(from, split), measure(split, to))
  }

  const palette = new Uint8Array(Math.max(boxes.length, 1) * 3)
  boxes.forEach(({ from, to }, k) => {
    let w = 0
    const c = [0, 0, 0]
    for (let i = from; i < to; i++) {
      const bin = bins[i]
      w += count[bin]
      for (let ch = 0; ch < 3; ch++) c[ch] += sum[ch][bin]
    }
    for (let ch = 0; ch < 3; ch++) palette[k * 3 + ch] = Math.round(c[ch] / w)
  })

  // Every bin to its nearest palette colour, worked out the first time the bin is met.
  const colours = palette.length / 3
  const lookup = new Int16Array(BINS).fill(-1)
  const nearest = (bin: number) => {
    let best = 0, bestD = Infinity
    for (let k = 0; k < colours; k++) {
      const dr = mean[0][bin] - palette[k * 3], dg = mean[1][bin] - palette[k * 3 + 1], db = mean[2][bin] - palette[k * 3 + 2]
      const d = dr * dr + dg * dg + db * db
      if (d < bestD) { bestD = d; best = k }
    }
    return best
  }
  const indices = frames.map(({ data }) => {
    const out = new Uint8Array(data.length / 4)
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const bin = binOf(data[i], data[i + 1], data[i + 2])
      let k = lookup[bin]
      if (k < 0) k = lookup[bin] = nearest(bin)
      out[p] = k
    }
    return out
  })
  return { palette, indices }
}

/** A growing byte buffer. */
class Bytes {
  private buf = new Uint8Array(1 << 16)
  length = 0
  byte(v: number) {
    if (this.length === this.buf.length) {
      const bigger = new Uint8Array(this.buf.length * 2)
      bigger.set(this.buf)
      this.buf = bigger
    }
    this.buf[this.length++] = v
  }
  u16(v: number) {
    this.byte(v & 0xff)
    this.byte((v >> 8) & 0xff)
  }
  text(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i))
  }
  all(v: ArrayLike<number>) {
    for (let i = 0; i < v.length; i++) this.byte(v[i])
  }
  done(): Uint8Array<ArrayBuffer> {
    return this.buf.slice(0, this.length)
  }
}

const MAX_CODE = 4096

/** The LZW-compressed image data of one frame, in sub-blocks of at most 255 bytes, ending with an empty one. */
function lzw(indices: Uint8Array, minCodeSize: number, out: Bytes): void {
  const clear = 1 << minCodeSize
  const end = clear + 1
  let size = minCodeSize + 1
  let next = end + 1
  const table = new Map<number, number>()

  const block = new Uint8Array(255)
  let filled = 0
  const flush = () => {
    if (!filled) return
    out.byte(filled)
    for (let i = 0; i < filled; i++) out.byte(block[i])
    filled = 0
  }
  let acc = 0
  let bits = 0
  const emit = (code: number) => {
    acc |= code << bits
    bits += size
    while (bits >= 8) {
      block[filled++] = acc & 0xff
      if (filled === 255) flush()
      acc >>>= 8
      bits -= 8
    }
    // The decoder adds a code for every one it reads (but the first): widen when its next one would not fit.
    if (next > (1 << size) - 1 && size < 12) size++
  }

  out.byte(minCodeSize)
  emit(clear)
  if (indices.length) {
    let prefix = indices[0]
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i]
      const key = (prefix << 8) | k
      const code = table.get(key)
      if (code !== undefined) {
        prefix = code
        continue
      }
      emit(prefix)
      if (next < MAX_CODE) {
        table.set(key, next++)
      } else {
        // The table is full: start a fresh one.
        emit(clear)
        table.clear()
        size = minCodeSize + 1
        next = end + 1
      }
      prefix = k
    }
    emit(prefix)
  }
  emit(end)
  if (bits > 0) {
    block[filled++] = acc & 0xff
    if (filled === 255) flush()
  }
  flush()
  out.byte(0)
}

/**
 * An animated GIF of `frames` (all the same size), frame `i` shown for `delaysMs[i]` (GIF
 * counts in 10 ms steps, so it is rounded to one). `loop` 0 plays forever.
 */
export function encodeGif(frames: readonly RgbaFrame[], delaysMs: readonly number[], loop = 0): Uint8Array<ArrayBuffer> {
  if (!frames.length) throw new Error('A GIF needs at least one frame.')
  const { width, height } = frames[0]
  for (const f of frames) {
    if (f.width !== width || f.height !== height || f.data.length !== width * height * 4) throw new Error('Every frame must be the same size.')
  }
  const { palette, indices } = quantize(frames)
  const table = new Uint8Array(256 * 3)
  table.set(palette)

  const out = new Bytes()
  out.text('GIF89a')
  out.u16(width)
  out.u16(height)
  out.byte(0xf7) // a global colour table of 256 entries, 8 bits a channel
  out.byte(0) // background colour
  out.byte(0) // square pixels
  out.all(table)
  // NETSCAPE2.0: how many times to play it again (0: for ever).
  out.byte(0x21); out.byte(0xff); out.byte(11); out.text('NETSCAPE2.0')
  out.byte(3); out.byte(1); out.u16(loop); out.byte(0)
  frames.forEach((_, i) => {
    // Graphic control: leave the frame in place, no transparency, the delay in hundredths of a second.
    out.byte(0x21); out.byte(0xf9); out.byte(4); out.byte(0b0000_0100)
    out.u16(Math.max(0, Math.round((delaysMs[i] ?? 0) / 10)))
    out.byte(0); out.byte(0)
    // The whole canvas, no local colour table, not interlaced.
    out.byte(0x2c); out.u16(0); out.u16(0); out.u16(width); out.u16(height); out.byte(0)
    lzw(indices[i], 8, out)
  })
  out.byte(0x3b)
  return out.done()
}
