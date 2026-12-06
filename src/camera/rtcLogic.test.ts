import { describe, expect, it } from 'vitest'
import {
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
