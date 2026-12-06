import { describe, expect, it } from 'vitest'
import {
  FALLBACK_TARGET_BYTES, FLIPBOOK_CLEAR_WITH_VOICE, FLIPBOOK_HOLD_BYTES, FLIPBOOK_ROOM_WITH_VOICE, VOICE_BACKLOG_BYTES, flipbookMaySend, voiceMaySend,
  QUALITY_MAX, QUALITY_MIN, iceConfig, isPolite, isStale, liveRemote, nextLink, nextQuality, peerState,
  pickTransceiver, sdpSession, shouldStopMedia, type Link, type TransceiverLike,
} from './rtcLogic'

const OFFER = 'v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n'

function tx(kind: string, o: Partial<{ mid: string | null; direction: string; current: string | null; sending: boolean; ended: boolean }> = {}): TransceiverLike {
  return {
    mid: o.mid ?? null,
    direction: o.direction ?? 'sendrecv',
    currentDirection: o.current ?? null,
    sender: { track: o.sending ? { kind } : null },
    receiver: { track: { kind, readyState: o.ended ? 'ended' : 'live' } },
  }
}

describe('roles', () => {
  it('the recipient gives way, the giver does not', () => {
    expect(isPolite('recipient')).toBe(true)
    expect(isPolite('giver')).toBe(false)
  })

  it('uses public STUN, and ?rtc=off gathers nothing', () => {
    expect(iceConfig(false).iceServers?.[0].urls).toContain('stun:stun.l.google.com:19302')
    expect(iceConfig(true)).toEqual({ iceServers: [], iceTransportPolicy: 'relay' })
  })
})

describe('sessions', () => {
  it('reads the session id from the o= line', () => {
    expect(sdpSession(OFFER)).toBe('4611731400430051336')
    expect(sdpSession('v=0\r\ns=-\r\n')).toBeNull()
  })

  it('a different session from the other side means start over', () => {
    expect(isStale(null, '1')).toBe(false) // first word from them
    expect(isStale('1', '1')).toBe(false) // a renegotiation, or an ICE restart
    expect(isStale('1', '2')).toBe(true) // they have a new peer connection
    expect(isStale('1', null)).toBe(false)
  })
})

describe('transceivers', () => {
  it('sends on the one already sending, else a negotiated one, never a stopped one', () => {
    const a = tx('video', { mid: null })
    const b = tx('video', { mid: '1' })
    const c = tx('video', { mid: '2', sending: true })
    const d = tx('video', { mid: '3', direction: 'stopped', sending: true })
    const e = tx('audio', { mid: '0', sending: true })
    expect(pickTransceiver([a, b, c, d, e], 'video')).toBe(c)
    expect(pickTransceiver([a, b, d, e], 'video')).toBe(b)
    expect(pickTransceiver([a, d, e], 'video')).toBe(a)
    expect(pickTransceiver([d, e], 'video')).toBeNull()
    expect(pickTransceiver([a, b, c, d, e], 'audio')).toBe(e)
  })

  it("shows the other side's track only while the negotiated direction says they send it", () => {
    const flowing = tx('video', { mid: '1', current: 'sendrecv' })
    expect(liveRemote([flowing], 'video')).toBe(flowing.receiver.track)
    expect(liveRemote([tx('video', { mid: '1', current: 'recvonly' })], 'video')).not.toBeNull()
    // They stopped sending (their camera is off), the track ended, or nothing is negotiated yet.
    expect(liveRemote([tx('video', { mid: '1', current: 'sendonly' })], 'video')).toBeNull()
    expect(liveRemote([tx('video', { mid: '1', current: 'inactive' })], 'video')).toBeNull()
    expect(liveRemote([tx('video', { mid: '1', current: 'sendrecv', ended: true })], 'video')).toBeNull()
    expect(liveRemote([tx('video', { mid: null, current: null })], 'video')).toBeNull()
    expect(liveRemote([flowing], 'audio')).toBeNull()
  })
})

describe('link', () => {
  it('connects, falls back on a timeout, and leaves the flipbook only once connected', () => {
    let l: Link = 'idle'
    l = nextLink(l, 'start')
    expect(l).toBe('connecting')
    expect(nextLink(l, 'connected')).toBe('p2p')
    l = nextLink(l, 'timeout')
    expect(l).toBe('fallback')
    // A fresh attempt while on the flipbook keeps the flipbook running until it connects.
    expect(nextLink(l, 'start')).toBe('fallback')
    expect(nextLink(l, 'lost')).toBe('fallback')
    expect(nextLink(l, 'timeout')).toBe('fallback')
    expect(nextLink(l, 'connected')).toBe('p2p')
    // A call that drops goes back to connecting, and a timeout is no news to a call that is up.
    expect(nextLink('p2p', 'lost')).toBe('connecting')
    expect(nextLink('p2p', 'timeout')).toBe('p2p')
    expect(nextLink('p2p', 'closed')).toBe('idle')
    expect(nextLink('fallback', 'closed')).toBe('idle')
  })

  it('reads the connection state, or the ICE state where that is all there is', () => {
    expect(peerState({ connectionState: 'connected' })).toBe('connected')
    expect(peerState({ iceConnectionState: 'completed' })).toBe('connected')
    expect(peerState({ iceConnectionState: 'checking' })).toBe('connecting')
    expect(peerState({ iceConnectionState: 'failed' })).toBe('failed')
    expect(peerState({})).toBe('new')
  })
})

describe('flipbook quality', () => {
  it('steps down for big frames or a backed-up socket, up for small ones, within bounds', () => {
    expect(nextQuality(0.6, 20_000, { target: 10_000 })).toBe(0.55)
    expect(nextQuality(0.6, 10_000, { target: 10_000, congested: true })).toBe(0.55)
    expect(nextQuality(0.6, 5_000, { target: 10_000 })).toBe(0.65)
    expect(nextQuality(0.6, 10_000, { target: 10_000 })).toBe(0.6)
    expect(nextQuality(QUALITY_MIN, 50_000)).toBe(QUALITY_MIN)
    expect(nextQuality(QUALITY_MAX, 10)).toBe(QUALITY_MAX)
  })
})

describe('the picture and the voice on one socket', () => {
  /** A voice chunk on the wire: the mark and 640 μ-law bytes. */
  const CHUNK = 641

  it('without the voice, the flipbook holds back only past 48 KB waiting, as before', () => {
    expect(FLIPBOOK_HOLD_BYTES).toBe(48_000)
    expect(flipbookMaySend(0, FALLBACK_TARGET_BYTES, false)).toBe(true)
    expect(flipbookMaySend(48_000, 60_000, false)).toBe(true)
    expect(flipbookMaySend(48_001, 1, false)).toBe(false)
  })

  it('with the voice, a frame goes only once the line has caught up, and only if it fits under 14 KB', () => {
    expect(FLIPBOOK_CLEAR_WITH_VOICE).toBe(2_000)
    expect(flipbookMaySend(0, FALLBACK_TARGET_BYTES, true)).toBe(true)
    expect(flipbookMaySend(2_000, 11_000, true)).toBe(true)
    // A frame still on its way (or more than ~3 voice chunks) waiting: the next one waits, so pictures never queue up ahead of the voice.
    expect(flipbookMaySend(2_001, 1_000, true)).toBe(false)
    expect(flipbookMaySend(12_000, 1_000, true)).toBe(false) // far below the 48 KB of before
    expect(flipbookMaySend(0, FLIPBOOK_ROOM_WITH_VOICE + 1, true)).toBe(false) // too big a frame waits for a smaller one
    expect(flipbookMaySend(1_500, 12_500, true)).toBe(true)
    expect(flipbookMaySend(1_500, 12_501, true)).toBe(false)
  })

  it('a voice chunk is dropped past ~16 KB waiting (stale speech is worse than a gap)', () => {
    expect(VOICE_BACKLOG_BYTES).toBe(16_000)
    expect(voiceMaySend(0)).toBe(true)
    expect(voiceMaySend(16_000)).toBe(true)
    expect(voiceMaySend(16_001)).toBe(false)
  })

  it('whatever the flipbook puts in beside the voice still leaves room for the next couple of chunks', () => {
    for (let buffered = 0; buffered <= 20_000; buffered += 250) {
      for (let frame = 1_000; frame <= 30_000; frame += 500) {
        if (!flipbookMaySend(buffered, frame, true)) continue
        expect(voiceMaySend(buffered + frame + CHUNK)).toBe(true)
        expect(voiceMaySend(buffered + frame + 2 * CHUNK)).toBe(true)
      }
    }
  })
})

describe('camera and mic on a change of seat', () => {
  it('stop only when the room, connected, says the seat is gone', () => {
    // A fresh welcome as a spectator, while connected: the seat went to another device.
    expect(shouldStopMedia('giver', 'spectator', true)).toBe(true)
    expect(shouldStopMedia('recipient', 'spectator', true)).toBe(true)
    // Whatever the page holds while the line is down or reconnecting proves nothing.
    expect(shouldStopMedia('giver', 'spectator', false)).toBe(false)
    expect(shouldStopMedia('recipient', 'spectator', false)).toBe(false)
    // Still a seat (the same one after a reconnect, or the other one): the switch is still there.
    expect(shouldStopMedia('giver', 'giver', true)).toBe(false)
    expect(shouldStopMedia('recipient', 'giver', true)).toBe(false)
    // Never had a seat: nothing of this device was on.
    expect(shouldStopMedia(null, 'spectator', true)).toBe(false)
  })
})
