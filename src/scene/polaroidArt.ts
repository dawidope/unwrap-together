/**
 * The printed faces of the gift: the polaroid (white border, the window for
 * the photo, the giver's message in their handwriting) and the slip the note
 * is written on. Sizes are in the CSS px of the direction A mockup; the
 * canvases are drawn `density` times larger.
 */

export const HAND = '"Reenie Beanie", "Bradley Hand", cursive'
const LABEL = 'Figtree, "Helvetica Neue", Arial, sans-serif'
const INK = '#26221d'
const PRINT = '#fffefb'
const SLIP = '#EFEAE0'

/** The polaroid of the mockup: 226 wide, a 200 square photo, 13 of border. */
export const PRINT_W = 226
export const PHOTO = 200
export const BORDER = 13
const GAP = 11
const FOOT = 14
/** The message is cut to this many characters (the create form allows no more). */
export const MESSAGE_MAX = 280
/** And the note to this many. */
export const NOTE_MAX = 120
/** Handwriting sizes to try, largest first; the first that fits `ROOM` px of height wins. */
const SIZES = [23, 21, 19, 17, 15.5]
const ROOM = 92
const LEADING = 0.96

/**
 * Calls `draw` when the print can be written: once the handwriting face and
 * the face of the "P.S." have arrived. If they are slow, `draw` is
 * called after 2.5 s anyway (a print in a fallback face beats no print) and
 * again when they do arrive. Returns a function that stops it.
 */
export function whenFacesReady(draw: () => void): () => void {
  if (typeof document === 'undefined' || !document.fonts) {
    draw()
    return () => undefined
  }
  let live = true
  let arrived = false
  const late = setTimeout(() => {
    if (live && !arrived) draw()
  }, 2500)
  const faces = [`32px ${HAND.split(',')[0]}`, `600 9px ${LABEL.split(',')[0]}`]
  void Promise.all(faces.map((f) => document.fonts.load(f).catch(() => undefined))).then(() => {
    arrived = true
    clearTimeout(late)
    if (live) draw()
  })
  return () => {
    live = false
    clearTimeout(late)
  }
}

/** Breaks `text` into lines no wider than `width`, at spaces where it can and inside a word where it must. */
export function wrapLines(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\n/)) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const tried = line ? `${line} ${word}` : word
      if (measure(tried) <= width) {
        line = tried
        continue
      }
      if (line) lines.push(line)
      line = word
      // A word longer than the line is cut where it runs out of room.
      while (measure(line) > width && line.length > 1) {
        let n = line.length - 1
        while (n > 1 && measure(line.slice(0, n)) > width) n--
        lines.push(line.slice(0, n))
        line = line.slice(n)
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

/**
 * Writes in a pen a little heavier than the face is drawn: its hairlines
 * would wash out to grey once the print is a few hundred pixels on a phone.
 */
function ink(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  ctx.fillStyle = INK
  ctx.strokeStyle = INK
  ctx.lineWidth = 0.7
  ctx.lineJoin = 'round'
  ctx.strokeText(text, x, y)
  ctx.fillText(text, x, y)
}

export type PrintArt = { canvas: HTMLCanvasElement; /** Height of the print in mockup px. */ height: number }

/**
 * The face of the polaroid. With `written` false it is the blank print: the
 * border and the dark window, as it leaves the camera.
 */
export function drawPrint(o: { message: string; from: string; density: number; written: boolean }): PrintArt {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const width = PHOTO
  const message = o.message.trim().slice(0, MESSAGE_MAX)
  const signature = o.from.trim() ? `— ${o.from.trim()}` : ''

  let size = SIZES[0]
  let lines: string[] = []
  if (o.written) {
    for (const s of SIZES) {
      size = s
      ctx.font = `${s}px ${HAND}`
      lines = wrapLines(message, width, (t) => ctx.measureText(t).width)
      if (lines.length * s * LEADING <= ROOM) break
    }
  }
  const text = lines.length * size * LEADING + (signature ? size * LEADING + 3 : 0)
  const height = Math.ceil(BORDER + PHOTO + GAP + Math.max(text, 52) + FOOT)

  canvas.width = Math.round(PRINT_W * o.density)
  canvas.height = Math.round(height * o.density)
  ctx.scale(o.density, o.density)
  ctx.fillStyle = PRINT
  ctx.fillRect(0, 0, PRINT_W, height)
  // The window, until the photo is laid over it.
  ctx.fillStyle = '#211e1b'
  ctx.fillRect(BORDER, BORDER, PHOTO, PHOTO)

  if (o.written) {
    ctx.textBaseline = 'alphabetic'
    ctx.font = `${size}px ${HAND}`
    let y = BORDER + PHOTO + GAP + size * 0.74
    for (const line of lines) {
      ink(ctx, line, BORDER, y)
      y += size * LEADING
    }
    if (signature) {
      ctx.textAlign = 'right'
      ink(ctx, signature, BORDER + width, y + 3)
    }
  }
  return { canvas, height }
}

export type SlipArt = { canvas: HTMLCanvasElement; width: number; height: number }

/** The note, on a slip of its own: a small "P.S." and the words in the same hand. */
export function drawSlip(o: { note: string; density: number }): SlipArt {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  // A long note is written smaller, so the slip stays a slip. Nothing is cut:
  // at the smallest size the slip grows as tall as the words need.
  let size = 23
  let lines: string[] = []
  for (const s of [23, 20, 17]) {
    size = s
    ctx.font = `${s}px ${HAND}`
    lines = wrapLines(o.note.trim().slice(0, NOTE_MAX), 170, (t) => ctx.measureText(t).width)
    if (lines.length <= 3) break
  }
  const widest = Math.max(40, ...lines.map((l) => ctx.measureText(l).width))
  const width = Math.ceil(widest + 28)
  const height = Math.ceil(7 + 11 + lines.length * size + 5)

  canvas.width = Math.round(width * o.density)
  canvas.height = Math.round(height * o.density)
  ctx.scale(o.density, o.density)
  ctx.fillStyle = SLIP
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#5F5A51'
  ctx.font = `600 9px ${LABEL}`
  ctx.fillText('P.S.', 14, 15)
  ctx.font = `${size}px ${HAND}`
  lines.forEach((line, i) => ink(ctx, line, 14, 18 + (i + 0.72) * size))
  return { canvas, width, height }
}
