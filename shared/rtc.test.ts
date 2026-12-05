import { expect, it } from 'vitest'
import { cleanRtcSignal } from './rtc.ts'
import { MAX_RTC_CHARS } from './rules.ts'

it('cleanRtcSignal keeps known fields of known kinds only', () => {
  expect(cleanRtcSignal({ kind: 'offer', sdp: 'v=0', x: 1 })).toEqual({ kind: 'offer', sdp: 'v=0' })
  expect(cleanRtcSignal({ kind: 'answer', sdp: 'v=0' })).toEqual({ kind: 'answer', sdp: 'v=0' })
  expect(cleanRtcSignal({ kind: 'bye', sdp: 'v=0' })).toEqual({ kind: 'bye' })
  expect(cleanRtcSignal({ kind: 'ice', candidate: { candidate: 'c', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'u', x: 1 } }))
    .toEqual({ kind: 'ice', candidate: { candidate: 'c', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'u' } })
})

it('cleanRtcSignal refuses anything else', () => {
  for (const bad of [
    null, 'offer', 42, {}, { kind: 'hello' }, { kind: 'offer' }, { kind: 'offer', sdp: '' }, { kind: 'offer', sdp: 7 },
    { kind: 'offer', sdp: 'x'.repeat(MAX_RTC_CHARS + 1) },
    { kind: 'ice' }, { kind: 'ice', candidate: 'c' }, { kind: 'ice', candidate: { candidate: 'c' } },
    { kind: 'ice', candidate: { candidate: 'c'.repeat(5000), sdpMid: '0' } },
    { kind: 'ice', candidate: { candidate: 'c', sdpMLineIndex: -1 } },
  ]) {
    expect(cleanRtcSignal(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull()
  }
})
