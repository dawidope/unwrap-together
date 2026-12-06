import type { VoiceRelay } from './voiceRelay'

/**
 * Call diagnostics, only with `?debug` in the address: the page keeps its peer connections, the
 * voice player and the voice through the room where the debug panel (CallDebug) can read them.
 * Without the flag nothing is kept.
 */
interface DebugHold { pcs: RTCPeerConnection[]; voice: HTMLAudioElement | null; local: MediaStream | null; relay: VoiceRelay | null }

export const callDebugOn = (): boolean =>
  typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')

export function debugHold(): DebugHold | null {
  if (!callDebugOn()) return null
  const w = window as unknown as { __utCall?: DebugHold }
  w.__utCall ??= { pcs: [], voice: null, local: null, relay: null }
  return w.__utCall
}

export function debugPeer(pc: RTCPeerConnection): void {
  const h = debugHold()
  if (!h) return
  h.pcs.push(pc)
  if (h.pcs.length > 6) h.pcs.shift()
}
