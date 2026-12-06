import type { RtcSignal } from '../../shared/protocol'
import { roomEvents } from '../net/events'

/** More than this waiting means nobody is going to take them: the oldest go. */
const MAX_HELD = 200

const held: RtcSignal[] = []
let consumer: ((s: RtcSignal) => void) | null = null
/** A consumer is about to be handed what is held: anything new waits behind it, so the order stays. */
let handing = false

/**
 * Keeps the room's call signals from the moment the room is joined, until the call is ready to take
 * them. The other side may offer the instant this side arrives, while the page (the 3D set and all)
 * is still being put up; without this, that first offer would be lost and the call would wait for a retry.
 */
export function holdSignals(): () => void {
  held.length = 0
  const off = roomEvents.on((e) => {
    if (e.t !== 'rtc') return
    if (consumer && !handing) consumer(e.data)
    else {
      held.push(e.data)
      if (held.length > MAX_HELD) held.shift()
    }
  })
  return () => {
    off()
    held.length = 0
    consumer = null
    handing = false
  }
}

/** The call takes the signals: those held so far (just after this, in order), then each as it comes. */
export function takeSignals(fn: (s: RtcSignal) => void): () => void {
  consumer = fn
  handing = true
  // Handed over a moment later, and only if still wanted: a call set up and torn down at once
  // (React's development double mount) leaves them to the one that stays.
  setTimeout(() => {
    if (consumer !== fn) return
    handing = false
    for (const s of held.splice(0)) fn(s)
  }, 0)
  return () => {
    if (consumer === fn) consumer = null
  }
}
