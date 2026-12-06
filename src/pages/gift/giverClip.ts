import type { ClipState } from '../../../shared/protocol'

const CLIP_EVERY_MS = 5000
const CLIP_TRIES = 40

/**
 * Asks for the recipient's reaction clip until there is one: at once, then every few seconds for a
 * while (it may arrive minutes after the gift has opened; the recipient decides). `nudge` asks again
 * right now and starts the count afresh: the room has just said the clip arrived.
 */
export function watchClip(o: {
  /** The clip, or null while there is none. May reject: asking again will not hurt. */
  ask(): Promise<string[] | null>
  onClip(frames: string[]): void
  every?: number
  tries?: number
}): { nudge(): void; stop(): void } {
  const every = o.every ?? CLIP_EVERY_MS
  const most = o.tries ?? CLIP_TRIES
  let live = true
  let got = false
  let asking = false
  let again = false
  let tries = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const ask = async () => {
    asking = true
    tries++
    let frames: string[] | null = null
    try {
      frames = await o.ask()
    } catch {
      // Not ours to see, or the network blinked.
    }
    asking = false
    if (!live) return
    if (frames && frames.length > 0) {
      got = true
      o.onClip(frames)
      return
    }
    if (again) {
      again = false
      void ask()
    } else if (tries < most) {
      timer = setTimeout(() => void ask(), every)
    }
  }
  void ask()

  return {
    nudge() {
      if (!live || got) return
      tries = 0
      // An answer already on its way may have been written before the clip was: ask once more after it.
      if (asking) {
        again = true
        return
      }
      clearTimeout(timer)
      void ask()
    },
    stop() {
      live = false
      clearTimeout(timer)
    },
  }
}

/**
 * What the giver's tag shows of the reaction: nothing, a print still developing (the room says the
 * clip is on its way, or there but not fetched yet), or the clip playing.
 */
export function giverClipView(state: ClipState | undefined, clip: readonly string[] | null | undefined): 'none' | 'coming' | 'playing' {
  if (clip && clip.length > 0) return 'playing'
  return state === 'sending' || state === 'sent' ? 'coming' : 'none'
}
