import type { RtcCandidate, RtcSignal } from './protocol.ts'
import { MAX_RTC_CHARS } from './rules.ts'

const MAX_CANDIDATE_CHARS = 2048
const MAX_FIELD_CHARS = 256

const shortString = (v: unknown, max = MAX_FIELD_CHARS): v is string => typeof v === 'string' && v.length <= max

/**
 * A signalling message as the room passes it on: only the fields a peer connection uses, each of a sane
 * size, or null if it is not one. The room never stores these; it checks, rebuilds and forwards them.
 */
export function cleanRtcSignal(x: unknown): RtcSignal | null {
  if (typeof x !== 'object' || x === null) return null
  const d = x as Record<string, unknown>
  switch (d.kind) {
    case 'offer':
    case 'answer':
      return typeof d.sdp === 'string' && d.sdp.length > 0 && d.sdp.length <= MAX_RTC_CHARS ? { kind: d.kind, sdp: d.sdp } : null
    case 'ice': {
      const c = d.candidate
      if (typeof c !== 'object' || c === null) return null
      const raw = c as Record<string, unknown>
      if (!shortString(raw.candidate, MAX_CANDIDATE_CHARS)) return null
      const candidate: RtcCandidate = { candidate: raw.candidate }
      if (shortString(raw.sdpMid)) candidate.sdpMid = raw.sdpMid
      if (typeof raw.sdpMLineIndex === 'number' && Number.isInteger(raw.sdpMLineIndex) && raw.sdpMLineIndex >= 0 && raw.sdpMLineIndex < 64) {
        candidate.sdpMLineIndex = raw.sdpMLineIndex
      }
      if (shortString(raw.usernameFragment)) candidate.usernameFragment = raw.usernameFragment
      // A candidate that names no media section cannot be added anywhere.
      if (candidate.sdpMid === undefined && candidate.sdpMLineIndex === undefined) return null
      return { kind: 'ice', candidate }
    }
    case 'bye':
      return { kind: 'bye' }
    default:
      return null
  }
}
