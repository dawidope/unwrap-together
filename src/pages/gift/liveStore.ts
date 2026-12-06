import { create } from 'zustand'
import type { Link } from '../../camera/rtcLogic'

/**
 * What changes many times a second while a gift is open, or comes and goes
 * with the call: the two faces, flipbook frames, the grip on each end of the
 * ribbon, the count of tiles off the box. It lives outside the page's own
 * state so that only the small captions that show it render when it changes;
 * the page, the Stage and the scene do not.
 */
export interface LiveState {
  /** This screen's own camera and mic, while they are on. */
  local?: MediaStream
  /** The partner's picture, straight from their device, while it comes. */
  remote?: MediaStream
  /** The partner's latest flipbook frame through the room (the call could not go device to device), while they keep coming. */
  theirs?: Blob
  /** Where the call stands. */
  link: Link
  /**
   * The partner's voice is coming: device to device, or (on the flipbook) through the room, which
   * counts once it runs here and either this side has a mic or the partner's voice has come.
   */
  voice: boolean
  /** ...but the browser will not play it until this screen is tapped. */
  deaf: boolean
  /** The call has been asking for a while and the partner's side never answered. */
  unanswered: boolean
  /** Grip on each end of the ribbon, 0..1. */
  pull: { giver: number; recipient: number }
  /** Tiles off the box. */
  peeled: number
  /** What this screen's own hands have done at least once: the hints for a first-timer go away with it. */
  acted: { swing: boolean; pull: boolean; peel: boolean }
}

export type Act = keyof LiveState['acted']

const START: LiveState = {
  local: undefined, remote: undefined, theirs: undefined, link: 'idle', voice: false, deaf: false, unanswered: false,
  pull: { giver: 0, recipient: 0 }, peeled: 0,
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
