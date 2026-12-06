/**
 * A name as it may stand in a file name: letters and digits, every other run of characters one
 * dash, at most 40 long. Empty (an emoji, only punctuation) gives `fallback`.
 */
export function safeName(name: string, fallback: string): string {
  const dashed = name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
  // By code point, so a letter outside the basic plane is never cut in half.
  const safe = [...dashed].slice(0, 40).join('').replace(/-+$/, '')
  return safe || fallback
}

/** `gift-from-Mia.jpg`; a PNG or WebP photo keeps its own extension. */
export function photoFileName(from: string, type = 'image/jpeg'): string {
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'
  return `gift-from-${safeName(from, 'gift')}.${ext}`
}

/** `reaction-Mia.gif`. */
export function reactionFileName(to: string): string {
  return `reaction-${safeName(to, 'reaction')}.gif`
}

export type Saved = 'shared' | 'downloaded' | 'cancelled'

/** A phone or a tablet: the device's main pointer is a finger. */
function touchFirst(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
}

/**
 * Saves a file on this device. On a phone the system share sheet takes it ("Save image",
 * "Save to Photos"); on a computer it is downloaded. A computer can often share files too
 * (Chrome on Windows, Safari on a Mac), but its share sheet has no "save", so it downloads.
 *
 * `navigator.share` is called before anything is awaited, so the tap that asked for the file
 * still counts as the user's gesture. Closing the share sheet is not a failure ('cancelled');
 * anything else the share sheet or the download throws is passed on.
 */
export async function saveFile(file: File): Promise<Saved> {
  if (touchFirst() && typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (e) {
      if ((e as { name?: unknown } | null)?.name === 'AbortError') return 'cancelled'
      throw e
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoked later, not now: some browsers are still reading the file when click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'downloaded'
}

/** A file made ahead of the tap that saves it. */
export interface Prepared {
  /** Starts making the file (once; again after a failure) and resolves with it. */
  prepare(): Promise<File>
  /** The file, once it is made. */
  ready(): File | null
}

export function prepared(make: () => Promise<File>): Prepared {
  let file: File | null = null
  let making: Promise<File> | null = null
  return {
    prepare() {
      making ??= make().then(
        (f) => (file = f),
        (e: unknown) => {
          making = null
          throw e
        },
      )
      return making
    },
    ready: () => file,
  }
}

/**
 * Saves a prepared file. A phone opens its share sheet only for about a second after a tap
 * (Safari), so a ready file goes to `saveFile` at once, with nothing awaited before it. If it is
 * not ready yet, `slow` comes first (to say "Saving…"), then the file is made and saved; should
 * the phone refuse by then, the file is kept, and the next tap takes the quick way.
 */
export async function savePrepared(file: Prepared, slow: () => Promise<void>): Promise<Saved> {
  const ready = file.ready()
  if (ready) return saveFile(ready)
  await slow()
  return saveFile(await file.prepare())
}
