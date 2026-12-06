import { describe, expect, it } from 'vitest'
import {
  FALLBACK_TARGET_BYTES, FLIPBOOK_CLEAR_WITH_VOICE, FLIPBOOK_HOLD_BYTES, FLIPBOOK_MAX_SEND_BYTES, FLIPBOOK_ROOM_WITH_VOICE, FlipbookPacer,
  QUALITY_MAX, QUALITY_MIN, QUALITY_START, VOICE_BACKLOG_BYTES, flipbookMayEncode, flipbookMaySend, iceConfig, isPolite, isStale,
  liveRemote, nextLink, nextQuality, peerState, pickTransceiver, sdpSession, shouldStopMedia, voiceMaySend, type Link, type TransceiverLike,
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

  it('before a frame is made, only the line is looked at, never a frame size', () => {
    expect(flipbookMayEncode(FLIPBOOK_CLEAR_WITH_VOICE, true)).toBe(true)
    expect(flipbookMayEncode(FLIPBOOK_CLEAR_WITH_VOICE + 1, true)).toBe(false)
    expect(flipbookMayEncode(FLIPBOOK_HOLD_BYTES, false)).toBe(true)
    expect(flipbookMayEncode(FLIPBOOK_HOLD_BYTES + 1, false)).toBe(false)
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

describe('FlipbookPacer', () => {
  /** A busy scene: the JPEG's size goes with its quality, 15 KB at the starting 0.6 (over the 14 KB room). */
  const sizeAt = (q: number) => Math.round(25_000 * q)
  const VOICE_PER_TICK = 1_603 // 16 KB/s of voice chunks, a tick being 100 ms (10 fps)

  /**
   * `ticks` of the flipbook on a line that carries `rate` bytes a second, with the voice sent or not:
   * which ticks sent a frame, and the most that ever waited ahead of a voice chunk.
   */
  function run(p: FlipbookPacer, o: { ticks: number; rate: number; voice: boolean; queue?: number }) {
    let queue = o.queue ?? 0
    let ahead = 0
    const sent: number[] = []
    for (let tick = 0; tick < o.ticks; tick++) {
      if (o.voice) {
        ahead = Math.max(ahead, queue)
        queue += VOICE_PER_TICK
      }
      queue = Math.max(0, queue - o.rate / 10)
      if (!p.ready(queue, o.voice)) continue
      const bytes = sizeAt(p.quality)
      if (!p.made(bytes, queue, o.voice)) continue
      sent.push(tick)
      queue += bytes
    }
    return { sent, ahead, queue }
  }

  it('starts at the usual quality', () => {
    expect(new FlipbookPacer().quality).toBe(QUALITY_START)
  })

  it('a frame too big for the room beside the voice is dropped, and the smaller ones after it go: the picture comes back', () => {
    const p = new FlipbookPacer()
    expect(sizeAt(p.quality)).toBeGreaterThan(FLIPBOOK_ROOM_WITH_VOICE)
    // The first frame, on a clear line: made, too big, dropped, and the next one is made smaller.
    expect(p.ready(0, true)).toBe(true)
    expect(p.made(sizeAt(p.quality), 0, true)).toBe(false)
    expect(p.quality).toBeLessThan(QUALITY_START)
    // The next tick still makes one (the size of the dropped one is not held against it), and it fits.
    expect(p.ready(0, true)).toBe(true)
    expect(p.made(sizeAt(p.quality), 0, true)).toBe(true)
    // And so on, for as long as the voice keeps sending, on a line with room for both.
    const r = run(p, { ticks: 50, rate: 200_000, voice: true })
    expect(r.sent.length).toBeGreaterThanOrEqual(45)
  })

  it('on a weak uplink with the voice on, the picture slows down but never stops, and the voice never waits behind a queue of it', () => {
    const p = new FlipbookPacer()
    const r = run(p, { ticks: 300, rate: 30_000, voice: true }) // 30 s at 30 KB/s
    // It keeps coming: frames all the way through, not just at the start.
    expect(r.sent.length).toBeGreaterThan(30)
    expect(r.sent.filter((t) => t >= 250).length).toBeGreaterThan(3)
    for (let i = 1; i < r.sent.length; i++) expect(r.sent[i] - r.sent[i - 1]).toBeLessThan(10)
    // At most one frame, and never more than the room, ahead of any voice chunk.
    expect(r.ahead).toBeLessThanOrEqual(FLIPBOOK_ROOM_WITH_VOICE)
    expect(voiceMaySend(r.ahead)).toBe(true)
  })

  it('once the voice stops, the picture goes at full gating again (up to 48 KB waiting)', () => {
    const p = new FlipbookPacer()
    // A while of the voice on a weak line: the frames are made small, and a backed-up line holds them back.
    run(p, { ticks: 100, rate: 30_000, voice: true })
    expect(p.ready(20_000, true)).toBe(false)
    // The voice stops: the same backlog no longer holds a frame back, and any size under the cap goes.
    expect(p.ready(20_000, false)).toBe(true)
    expect(p.made(sizeAt(p.quality), 20_000, false)).toBe(true)
    expect(p.made(20_000, 40_000, false)).toBe(true)
    expect(p.ready(FLIPBOOK_HOLD_BYTES + 1, false)).toBe(false)
    // On a good line it sends every tick again.
    const r = run(p, { ticks: 50, rate: 500_000, voice: false })
    expect(r.sent.length).toBe(50)
  })

  it('never sends a frame over the size cap, voice or not', () => {
    const p = new FlipbookPacer()
    expect(p.made(FLIPBOOK_MAX_SEND_BYTES + 1, 0, false)).toBe(false)
    expect(p.made(FLIPBOOK_MAX_SEND_BYTES, 0, false)).toBe(true)
    expect(p.made(FLIPBOOK_MAX_SEND_BYTES + 1, 0, true)).toBe(false)
  })

  it('a busy line skips the tick and makes the next frames smaller', () => {
    const p = new FlipbookPacer()
    expect(p.ready(FLIPBOOK_CLEAR_WITH_VOICE + 1, true)).toBe(false)
    expect(p.quality).toBeCloseTo(QUALITY_START - 0.05, 6)
    expect(p.ready(FLIPBOOK_HOLD_BYTES + 1, false)).toBe(false)
    expect(p.quality).toBeCloseTo(QUALITY_START - 0.1, 6)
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
