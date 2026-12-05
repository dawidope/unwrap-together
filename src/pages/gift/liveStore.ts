import { create } from 'zustand'

/**
 * What changes many times a second while a gift is open: camera frames, the
 * grip on each end of the ribbon, the count of tiles off the box. It lives
 * outside the page's own state so that only the small captions that show it
 * render when it changes; the page, the Stage and the scene do not.
 */
export interface LiveState {
  /** The camera frame this screen just sent, for its own chip. */
  mine?: Blob
  /** The partner's latest frame, while they keep coming. */
  theirs?: Blob
  /** Grip on each end of the ribbon, 0..1. */
  pull: { giver: number; recipient: number }
  /** Tiles off the box. */
  peeled: number
  /** What this screen's own hands have done at least once: the hints for a first-timer go away with it. */
  acted: { swing: boolean; pull: boolean; peel: boolean }
}

export type Act = keyof LiveState['acted']

const START: LiveState = {
  mine: undefined, theirs: undefined, pull: { giver: 0, recipient: 0 }, peeled: 0,
  acted: { swing: false, pull: false, peel: false },
}

export const useLive = create<LiveState>(() => START)

/** Back to nothing: for the start and the end of a visit. */
export function resetLive(): void {
  useLive.setState(START)
}

/** This screen's hands have done it once; a no-op (no render) every time after. */
export function markActed(act: Act): void {
  useLive.setState((s) => (s.acted[act] ? s : { acted: { ...s.acted, [act]: true } }))
}
