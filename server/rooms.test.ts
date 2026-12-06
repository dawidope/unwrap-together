import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Rooms, type SocketLike } from './rooms.ts'
import { MemoryStore } from './store.ts'
import { sha256Hex } from '../shared/ids.ts'
import type { GiftRecord } from './gift.ts'
import { FRAME_ROLE_BYTE, VOICE_MARK, VOICE_ROLE_BYTE, type ServerMsg } from '../shared/protocol.ts'
import { MAX_FRAMES_PER_SEC, MAX_MSGS_PER_SEC, MAX_MSG_BURST, MAX_RTC_CHARS, MAX_RTC_PER_SEC, MAX_VOICE_BYTES, MAX_VOICE_PER_SEC } from '../shared/rules.ts'

class FakeSocket implements SocketLike {
  sent: (string | Uint8Array)[] = []
  closed: { code?: number; reason?: string } | null = null
  private onMessage: Array<(e: { data: string | ArrayBuffer | Uint8Array }) => void> = []
  private onClose: Array<() => void> = []
  send(d: string | Uint8Array) { this.sent.push(d) }
  close(code?: number, reason?: string) { this.closed = { code, reason } }
  addEventListener(type: 'message' | 'close', fn: never) {
    if (type === 'message') this.onMessage.push(fn)
    else this.onClose.push(fn)
  }
  emit(data: string | ArrayBuffer | Uint8Array) { this.onMessage.forEach((f) => f({ data })) }
  emitJson(o: unknown) { this.emit(JSON.stringify(o)) }
  disconnect() { this.onClose.forEach((f) => f()) }
  msgs(): ServerMsg[] { return this.sent.filter((s): s is string => typeof s === 'string').map((s) => JSON.parse(s)) }
  frames(): Uint8Array[] { return this.sent.filter((s): s is Uint8Array => typeof s !== 'string') }
}

const KEY = 'giver-secret'
let store: MemoryStore
let rooms: Rooms
let seq = 0

async function makeGift(over: Partial<GiftRecord> = {}): Promise<GiftRecord> {
  const g: GiftRecord = {
    id: `GIFT${String(++seq).padStart(6, '0')}`, mode: 'box', look: 'kraft-ink', from: 'A', to: 'B', message: 'hi',
    giverKeyHash: await sha256Hex(KEY), createdAt: new Date(0).toISOString(), status: 'wrapped', ...over,
  }
  await store.putGift(g)
  return g
}

async function join(id: string, clientId: string, giverKey?: string, remembered?: boolean) {
  const s = new FakeSocket()
  const p = rooms.attach(id, s)
  s.emitJson({ t: 'hello', clientId, giverKey, remembered })
  await p
  return s
}
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_700_000_000_000)
  store = new MemoryStore()
  rooms = new Rooms({ store, now: () => Date.now(), random: () => 0.5, setInterval })
})
afterEach(() => vi.useRealTimers())

describe('Rooms', () => {
  it('welcome after hello; unknown gift closes 4004', async () => {
    const g = await makeGift()
    const s = await join(g.id, 'c1')
    expect(s.msgs()[0]).toMatchObject({ t: 'welcome', you: 'recipient' })
    const bad = new FakeSocket()
    const p = rooms.attach('nope', bad)
    bad.emitJson({ t: 'hello', clientId: 'x' })
    await p
    expect(bad.msgs()[0]).toEqual({ t: 'error', code: 'not_found' })
    expect(bad.closed?.code).toBe(4004)
  })

  it('closes 4000 when hello does not arrive in 5s; malformed JSON keeps socket', async () => {
    const g = await makeGift()
    const s = new FakeSocket()
    const p = rooms.attach(g.id, s)
    s.emit('{nope')
    await flush()
    expect(s.msgs()[0]).toEqual({ t: 'error', code: 'bad_message' })
    expect(s.closed).toBeNull()
    await vi.advanceTimersByTimeAsync(5000)
    await p
    expect(s.closed?.code).toBe(4000)
  })

  it('wrong giver key gets recipient seat', async () => {
    const g = await makeGift()
    const s = await join(g.id, 'c1', 'wrong')
    expect(s.msgs()[0]).toMatchObject({ t: 'welcome', you: 'recipient' })
    const gv = await join(g.id, 'c2', KEY)
    expect(gv.msgs()[0]).toMatchObject({ t: 'welcome', you: 'giver' })
  })

  it('a second tab with the remembered giver key is told the giver is elsewhere, and the giver keeps the seat', async () => {
    const g = await makeGift()
    const first = await join(g.id, 'tab1', KEY)
    const second = await join(g.id, 'tab2', KEY, true)
    expect(second.msgs()[0]).toMatchObject({ t: 'welcome', you: 'spectator', giverElsewhere: true })
    expect(first.msgs().filter((m: { t: string }) => m.t === 'welcome')).toHaveLength(1)
    const rec = await join(g.id, 'other-browser')
    expect(rec.msgs()[0]).toMatchObject({ t: 'welcome', you: 'recipient' })
  })

  it("relays frames to the other seat with role byte; spectators' frames dropped", async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    const spec = await join(g.id, 's')
    expect(spec.msgs()[0]).toMatchObject({ you: 'spectator' })
    giver.emit(new Uint8Array([9, 8, 7]))
    await flush()
    expect([...rec.frames()[0]]).toEqual([0, 9, 8, 7])
    expect(spec.frames()).toHaveLength(0)
    expect(giver.frames()).toHaveLength(0)
    spec.emit(new Uint8Array([1]))
    await flush()
    expect(rec.frames()).toHaveLength(1)
    expect(giver.frames()).toHaveLength(0)
    rec.emit(new Uint8Array([5]))
    await flush()
    expect([...giver.frames()[0]]).toEqual([1, 5])
    // size and rate limits
    giver.emit(new Uint8Array(65_537))
    await flush()
    expect(rec.frames()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    for (let i = 0; i < 20; i++) giver.emit(new Uint8Array([1]))
    await flush()
    expect(rec.frames()).toHaveLength(1 + MAX_FRAMES_PER_SEC)
  })

  describe('voice (when the call cannot go device to device)', () => {
    const VOICE_BYTES: number[] = [VOICE_ROLE_BYTE.giver, VOICE_ROLE_BYTE.recipient]
    const voice = (s: FakeSocket) => s.frames().filter((f) => VOICE_BYTES.includes(f[0]))
    const pictures = (s: FakeSocket) => s.frames().filter((f) => !VOICE_BYTES.includes(f[0]))
    /** A voice chunk as a client sends it: the mark, then `n` μ-law bytes. */
    const chunk = (n = 640, fill = 0x7f) => {
      const b = new Uint8Array(1 + n).fill(fill)
      b[0] = VOICE_MARK
      return b
    }
    const seats = async () => {
      const g = await makeGift()
      const giver = await join(g.id, 'g', KEY)
      const rec = await join(g.id, 'r')
      const spec = await join(g.id, 's')
      expect(spec.msgs()[0]).toMatchObject({ you: 'spectator' })
      return { g, giver, rec, spec }
    }

    it('goes to the other seat only, its first byte saying whose voice it is', async () => {
      const { g, giver, rec, spec } = await seats()
      giver.emit(chunk(640, 0x2a))
      await flush()
      expect(voice(rec)).toHaveLength(1)
      const got = voice(rec)[0]
      expect(got.byteLength).toBe(641)
      expect(got[0]).toBe(VOICE_ROLE_BYTE.giver)
      expect(got.subarray(1).every((b) => b === 0x2a)).toBe(true)
      expect(pictures(rec)).toHaveLength(0)
      expect(giver.frames()).toHaveLength(0)
      expect(spec.frames()).toHaveLength(0)

      rec.emit(chunk(640, 0x11))
      await flush()
      expect(voice(giver)).toHaveLength(1)
      expect(voice(giver)[0][0]).toBe(VOICE_ROLE_BYTE.recipient)
      expect(voice(giver)[0][1]).toBe(0x11)
      expect(voice(rec)).toHaveLength(1)
      expect(spec.frames()).toHaveLength(0)
      // Not game state, and never kept.
      expect(await store.getSnapshot(g.id)).not.toHaveProperty('voice')
    })

    it("a spectator's voice goes nowhere", async () => {
      const { giver, rec, spec } = await seats()
      spec.emit(chunk())
      await flush()
      expect(giver.frames()).toHaveLength(0)
      expect(rec.frames()).toHaveLength(0)
      expect(spec.frames()).toHaveLength(0)
    })

    it('drops a chunk over the size cap, and a mark with nothing after it', async () => {
      const { giver, rec } = await seats()
      giver.emit(chunk(MAX_VOICE_BYTES)) // one byte over, with the mark
      giver.emit(new Uint8Array([VOICE_MARK]))
      await flush()
      expect(rec.frames()).toHaveLength(0)
      giver.emit(chunk(MAX_VOICE_BYTES - 1))
      await flush()
      expect(voice(rec)).toHaveLength(1)
      expect(voice(rec)[0].byteLength).toBe(MAX_VOICE_BYTES)
    })

    it('drops chunks over the rate, and comes back the next second', async () => {
      const { giver, rec } = await seats()
      for (let i = 0; i < MAX_VOICE_PER_SEC + 25; i++) giver.emit(chunk())
      await flush()
      expect(voice(rec)).toHaveLength(MAX_VOICE_PER_SEC)
      expect(giver.msgs().filter((m) => m.t === 'error')).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(1000)
      giver.emit(chunk())
      await flush()
      expect(voice(rec)).toHaveLength(MAX_VOICE_PER_SEC + 1)
    })

    it('has its own budget: pictures and words still go through as before', async () => {
      const { giver, rec } = await seats()
      // A second of a call on the flipbook: 25 voice chunks and 10 pictures from each side, and the ribbon.
      for (let i = 0; i < 25; i++) {
        giver.emit(chunk())
        rec.emit(chunk())
        if (i % 5 < 2) {
          giver.emit(new Uint8Array([0xff, 0xd8, i]))
          rec.emit(new Uint8Array([0xff, 0xd8, i]))
        }
        giver.emitJson({ t: 'pull', amount: 0.5 })
        await vi.advanceTimersByTimeAsync(40)
      }
      expect(voice(rec)).toHaveLength(25)
      expect(voice(giver)).toHaveLength(25)
      expect(pictures(rec)).toHaveLength(10)
      expect(pictures(giver)).toHaveLength(10)
      expect([...pictures(rec)[0]]).toEqual([FRAME_ROLE_BYTE.giver, 0xff, 0xd8, 0])
      expect([...pictures(giver)[0]]).toEqual([FRAME_ROLE_BYTE.recipient, 0xff, 0xd8, 0])
      expect(rec.msgs().filter((m) => m.t === 'pull')).toHaveLength(25)
      // The picture budget is untouched by a full voice budget, and the other way round.
      await vi.advanceTimersByTimeAsync(1000)
      for (let i = 0; i < MAX_VOICE_PER_SEC; i++) giver.emit(chunk())
      for (let i = 0; i < MAX_FRAMES_PER_SEC; i++) giver.emit(new Uint8Array([0xff, 0xd8, i]))
      await flush()
      expect(voice(rec)).toHaveLength(25 + MAX_VOICE_PER_SEC)
      expect(pictures(rec)).toHaveLength(10 + MAX_FRAMES_PER_SEC)
    })
  })

  it('relays rtc only between the two seats', async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    const spec = await join(g.id, 's')
    expect(spec.msgs()[0]).toMatchObject({ you: 'spectator' })
    const rtc = (s: FakeSocket) => s.msgs().filter((m) => m.t === 'rtc')

    giver.emitJson({ t: 'rtc', data: { kind: 'offer', sdp: 'v=0 offer', extra: 'dropped' } })
    await flush()
    expect(rtc(rec)).toEqual([{ t: 'rtc', data: { kind: 'offer', sdp: 'v=0 offer' } }])
    expect(rtc(giver)).toHaveLength(0)
    expect(rtc(spec)).toHaveLength(0)

    rec.emitJson({ t: 'rtc', data: { kind: 'answer', sdp: 'v=0 answer' } })
    rec.emitJson({ t: 'rtc', data: { kind: 'ice', candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0, junk: 1 } } })
    rec.emitJson({ t: 'rtc', data: { kind: 'bye' } })
    await flush()
    expect(rtc(giver)).toEqual([
      { t: 'rtc', data: { kind: 'answer', sdp: 'v=0 answer' } },
      { t: 'rtc', data: { kind: 'ice', candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 } } },
      { t: 'rtc', data: { kind: 'bye' } },
    ])
    expect(rtc(spec)).toHaveLength(0)

    // A spectator cannot call either seat; nonsense is not passed on.
    spec.emitJson({ t: 'rtc', data: { kind: 'offer', sdp: 'v=0 spectator' } })
    giver.emitJson({ t: 'rtc', data: { kind: 'shout', sdp: 'x' } })
    giver.emitJson({ t: 'rtc', data: { kind: 'ice', candidate: { candidate: 'c' } } })
    giver.emitJson({ t: 'rtc' })
    await flush()
    expect(rtc(rec)).toHaveLength(1)
    expect(rtc(giver)).toHaveLength(3)
    // Nothing of it is game state, and nothing of it is kept.
    expect(rec.msgs().filter((m) => m.t === 'error')).toHaveLength(0)
    expect(await store.getSnapshot(g.id)).not.toHaveProperty('rtc')
  })

  it('never relays rtc to or from the elf', async () => {
    const g = await makeGift({ mode: 'pinata', demo: true })
    const rec = await join(g.id, 'r')
    expect(rec.msgs()[0]).toMatchObject({ state: { bot: true } })
    const spec = await join(g.id, 's')
    rec.emitJson({ t: 'rtc', data: { kind: 'offer', sdp: 'v=0' } })
    await flush()
    expect(spec.msgs().filter((m) => m.t === 'rtc')).toHaveLength(0)
    expect(rec.msgs().filter((m) => m.t === 'rtc')).toHaveLength(0)
  })

  it('tells the other seat to hang up when a seat changes hands', async () => {
    const g = await makeGift()
    const g1 = await join(g.id, 'g1', KEY)
    const rec = await join(g.id, 'r')
    const bye = (s: FakeSocket) => s.msgs().filter((m) => m.t === 'rtc' && m.data.kind === 'bye')
    // The first holder of a seat is no change of hands.
    expect(bye(g1)).toHaveLength(0)
    expect(bye(rec)).toHaveLength(0)
    // The same giver on another device: the recipient's call with the old one is over.
    const g2 = await join(g.id, 'g2', KEY)
    await flush()
    expect(bye(rec)).toHaveLength(1)
    expect(bye(g1)).toHaveLength(0)
    expect(bye(g2)).toHaveLength(0)
    // The recipient coming back on the same client (a reconnect) is not a new person.
    const rec2 = await join(g.id, 'r')
    await flush()
    expect(bye(g2)).toHaveLength(0)
    expect(bye(rec2)).toHaveLength(0)
  })

  it('drops oversized rtc', async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    const rtc = () => rec.msgs().filter((m) => m.t === 'rtc')
    giver.emitJson({ t: 'rtc', data: { kind: 'offer', sdp: 'x'.repeat(MAX_RTC_CHARS) } })
    giver.emitJson({ t: 'rtc', data: { kind: 'ice', candidate: { candidate: 'c'.repeat(4000), sdpMid: '0' } } })
    await flush()
    expect(rtc()).toHaveLength(0)
    giver.emitJson({ t: 'rtc', data: { kind: 'offer', sdp: 'x'.repeat(MAX_RTC_CHARS - 100) } })
    await flush()
    expect(rtc()).toHaveLength(1)
  })

  it('drops JSON messages over the per-socket rate', async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    const pulls = () => giver.msgs().filter((m) => m.t === 'pull')
    // A flood, all at once: what the burst allows gets through (the hello took one), the rest is dropped
    // without a word, without changing the room, and without being passed on.
    for (let i = 0; i < 500; i++) rec.emitJson({ t: 'pull', amount: i < 400 ? 0.3 : 0.9 })
    await flush()
    expect(pulls()).toHaveLength(MAX_MSG_BURST - 1)
    expect(pulls().every((m) => m.t === 'pull' && m.amount === 0.3)).toBe(true)
    expect(rec.msgs().filter((m) => m.t === 'error')).toHaveLength(0)
    // Rubbish counts against the same allowance: it is not answered either, once that is spent.
    for (let i = 0; i < 50; i++) rec.emit('not json')
    await flush()
    expect(rec.msgs().filter((m) => m.t === 'error')).toHaveLength(0)
    // The other socket is not held back by it.
    giver.emitJson({ t: 'pull', amount: 0.5 })
    await flush()
    expect(rec.msgs().filter((m) => m.t === 'pull')).toHaveLength(1)
    // It comes back at the sustained rate, up to the burst and no further.
    await vi.advanceTimersByTimeAsync(500)
    for (let i = 0; i < 200; i++) rec.emitJson({ t: 'pull', amount: 0.4 })
    await flush()
    expect(pulls()).toHaveLength(MAX_MSG_BURST - 1 + MAX_MSGS_PER_SEC / 2)
    await vi.advanceTimersByTimeAsync(60_000)
    for (let i = 0; i < 500; i++) rec.emitJson({ t: 'pull', amount: 0.4 })
    await flush()
    expect(pulls()).toHaveLength(MAX_MSG_BURST - 1 + MAX_MSGS_PER_SEC / 2 + MAX_MSG_BURST)
  })

  it('lets a hand on the ribbon through untouched: 25 pulls a second, both seats, a camera signalling, a tab waking up', async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    const got = (s: FakeSocket) => s.msgs().filter((m) => m.t === 'pull')
    // Ten seconds of both holding their ends (below the mark, so the ribbon stays tied), with ice trickling.
    for (let i = 0; i < 250; i++) {
      giver.emitJson({ t: 'pull', amount: 0.5, p: [-1.2, 0.3, 0.6] })
      rec.emitJson({ t: 'pull', amount: 0.5, p: [-0.3, 0.3, 1.2] })
      if (i % 5 === 0) rec.emitJson({ t: 'rtc', data: { kind: 'ice', candidate: { candidate: `c${i}`, sdpMid: '0' } } })
      await vi.advanceTimersByTimeAsync(40)
    }
    expect(got(rec)).toHaveLength(250)
    expect(got(giver)).toHaveLength(250)
    expect(giver.msgs().filter((m) => m.t === 'rtc')).toHaveLength(50)
    // A tab that slept sends what it held back in one go: two seconds' worth still passes.
    for (let i = 0; i < 50; i++) rec.emitJson({ t: 'pull', amount: 0.5, p: [-0.3, 0.3, 1.2] })
    rec.emitJson({ t: 'pull', amount: 0 })
    await flush()
    expect(got(giver)).toHaveLength(301)
  })

  it('lets the piñata rope through at thirty a second', async () => {
    const g = await makeGift({ mode: 'pinata' })
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    await vi.advanceTimersByTimeAsync(4000)
    const before = rec.msgs().filter((m) => m.t === 'rope').length
    for (let i = 0; i < 300; i++) {
      giver.emitJson({ t: 'rope', x: 0.1, y: 0.1 })
      await vi.advanceTimersByTimeAsync(1000 / 30)
    }
    expect(rec.msgs().filter((m) => m.t === 'rope').length - before).toBe(300)
  })

  it('rate-limits rtc per sender', async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    const rtc = () => rec.msgs().filter((m) => m.t === 'rtc')
    for (let i = 0; i < MAX_RTC_PER_SEC + 20; i++) giver.emitJson({ t: 'rtc', data: { kind: 'ice', candidate: { candidate: `c${i}`, sdpMid: '0' } } })
    await flush()
    expect(rtc()).toHaveLength(MAX_RTC_PER_SEC)
    await vi.advanceTimersByTimeAsync(1000)
    giver.emitJson({ t: 'rtc', data: { kind: 'bye' } })
    await flush()
    expect(rtc()).toHaveLength(MAX_RTC_PER_SEC + 1)
  })

  it('persists snapshot on phase change', async () => {
    const g = await makeGift()
    await join(g.id, 'g', KEY)
    expect(await store.getSnapshot(g.id)).toBeNull()
    await join(g.id, 'r')
    await flush()
    expect((await store.getSnapshot(g.id))?.phase).toBe('together')
  })

  it('demo gift: elf fills giver seat and moves the rope', async () => {
    const g = await makeGift({ mode: 'pinata', demo: true })
    const rec = await join(g.id, 'r')
    await vi.advanceTimersByTimeAsync(4000)
    const states = rec.msgs().filter((m) => m.t === 'state')
    expect(states.at(-1)).toMatchObject({ state: { bot: true, phase: 'open' } })
    const ropes = rec.msgs().filter((m) => m.t === 'rope')
    expect(ropes.length).toBeGreaterThan(5)
    expect(new Set(ropes.map((r) => JSON.stringify(r))).size).toBeGreaterThan(3)
  })

  it('demo welcome already shows the elf', async () => {
    const g = await makeGift({ mode: 'pinata', demo: true })
    const rec = await join(g.id, 'r')
    const first = rec.msgs()[0]
    expect(first).toMatchObject({
      t: 'welcome', you: 'recipient',
      state: { bot: true, phase: 'together', paused: false, seats: { giver: true, recipient: true } },
    })
    // no lobby blink: nothing the recipient receives ever says lobby or an empty giver seat
    for (const m of rec.msgs()) {
      if (m.t === 'welcome' || m.t === 'state') expect(m.state).toMatchObject({ bot: true, seats: { giver: true } })
    }
  })

  it('demo welcome for the real giver has no elf', async () => {
    const g = await makeGift({ mode: 'pinata', demo: true })
    const giver = await join(g.id, 'g', KEY)
    expect(giver.msgs()[0]).toMatchObject({ t: 'welcome', you: 'giver', state: { bot: false, seats: { giver: true } } })
  })

  it('elf leaves when a real giver joins with the demo key', async () => {
    const g = await makeGift({ mode: 'pinata', demo: true })
    const rec = await join(g.id, 'r')
    await vi.advanceTimersByTimeAsync(4000)
    const giver = await join(g.id, 'g', KEY)
    expect(giver.msgs()[0]).toMatchObject({ you: 'giver', state: { bot: false } })
    const before = rec.msgs().filter((m) => m.t === 'rope').length
    await vi.advanceTimersByTimeAsync(1000)
    expect(rec.msgs().filter((m) => m.t === 'rope').length).toBe(before)
  })

  it('marks gift opened on reveal', async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    for (let i = 0; i < 8; i++) {
      giver.emitJson({ t: 'pull', amount: 1 })
      rec.emitJson({ t: 'pull', amount: 1 })
      await vi.advanceTimersByTimeAsync(100)
    }
    rec.emitJson({ t: 'peel', tiles: Array.from({ length: 280 }, (_, i) => i) })
    await flush()
    expect((await store.getGift(g.id))?.status).toBe('opened')
    expect((await store.getSnapshot(g.id))?.phase).toBe('reveal')
  })

  it('drops an empty room after 60s', async () => {
    const g = await makeGift()
    const s = await join(g.id, 'r')
    expect(rooms.roomCount()).toBe(1)
    s.disconnect()
    await vi.advanceTimersByTimeAsync(61_000)
    expect(rooms.roomCount()).toBe(0)
  })
})

describe('Rooms robustness', () => {
  it('elf returns when the human giver leaves a demo gift', async () => {
    const g = await makeGift({ mode: 'pinata', demo: true })
    const rec = await join(g.id, 'r')
    await vi.advanceTimersByTimeAsync(4000)
    const giver = await join(g.id, 'g', KEY)
    await vi.advanceTimersByTimeAsync(500)
    giver.disconnect()
    await vi.advanceTimersByTimeAsync(100)
    const states = rec.msgs().filter((m) => m.t === 'state')
    expect(states.at(-1)).toMatchObject({ state: { bot: true } })
    const before = rec.msgs().filter((m) => m.t === 'rope').length
    await vi.advanceTimersByTimeAsync(1000)
    expect(rec.msgs().filter((m) => m.t === 'rope').length).toBeGreaterThan(before)
  })

  it('a socket closing during hello does not leak the room', async () => {
    const g = await makeGift()
    const s = new FakeSocket()
    const p = rooms.attach(g.id, s)
    s.emitJson({ t: 'hello', clientId: 'c' })
    s.disconnect()
    await p
    await vi.advanceTimersByTimeAsync(61_000)
    expect(rooms.roomCount()).toBe(0)
  })

  it('closes 1011 on a store error during hello', async () => {
    const g = await makeGift()
    vi.spyOn(store, 'getSnapshot').mockRejectedValue(new Error('boom'))
    const s = new FakeSocket()
    const p = rooms.attach(g.id, s)
    s.emitJson({ t: 'hello', clientId: 'c' })
    await p
    expect(s.closed?.code).toBe(1011)
  })

  it('retries the snapshot after a failed write', async () => {
    const g = await makeGift()
    const spy = vi.spyOn(store, 'putSnapshot').mockRejectedValueOnce(new Error('boom'))
    await join(g.id, 'g', KEY)
    await join(g.id, 'r')
    await vi.advanceTimersByTimeAsync(300)
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect((await store.getSnapshot(g.id))?.phase).toBe('together')
  })

  it('relays frames sent as Blob', async () => {
    const g = await makeGift()
    const giver = await join(g.id, 'g', KEY)
    const rec = await join(g.id, 'r')
    giver.emit(new Blob([new Uint8Array([4, 2])]) as unknown as Uint8Array)
    await vi.advanceTimersByTimeAsync(10)
    expect([...rec.frames()[0]]).toEqual([0, 4, 2])
  })

  it('a displaced client is told its new seat', async () => {
    const g = await makeGift()
    const a = await join(g.id, 'a')
    expect(a.msgs()[0]).toMatchObject({ t: 'welcome', you: 'recipient' })
    // Lobby: the newest recipient takes the seat, and the one who had it hears so.
    const b = await join(g.id, 'b')
    expect(b.msgs()[0]).toMatchObject({ t: 'welcome', you: 'recipient' })
    expect(a.msgs().filter((m) => m.t === 'welcome').at(-1)).toMatchObject({ you: 'spectator', state: { seats: { recipient: true } } })
    // The same for the giver's seat; nobody else is told anything new.
    const g1 = await join(g.id, 'g1', KEY)
    const g2 = await join(g.id, 'g2', KEY)
    expect(g2.msgs()[0]).toMatchObject({ t: 'welcome', you: 'giver' })
    expect(g1.msgs().filter((m) => m.t === 'welcome').map((m) => m.t === 'welcome' && m.you)).toEqual(['giver', 'spectator'])
    expect(b.msgs().filter((m) => m.t === 'welcome')).toHaveLength(1)
    expect(a.msgs().filter((m) => m.t === 'welcome')).toHaveLength(2)
  })

  it('a malformed gift id is not looked up', async () => {
    const spy = vi.spyOn(store, 'getGift')
    for (const id of ['../GIFT00001', 'GIFT00001', 'GIFT0000001', 'GIFT00000!', '']) {
      const s = new FakeSocket()
      const p = rooms.attach(id, s)
      s.emitJson({ t: 'hello', clientId: 'x' })
      await p
      expect(s.msgs()[0]).toEqual({ t: 'error', code: 'not_found' })
      expect(s.closed?.code).toBe(4004)
    }
    expect(spy).not.toHaveBeenCalled()
  })

  it('closeAll writes the snapshots before it closes the sockets', async () => {
    const g = await makeGift()
    const s = await join(g.id, 'r')
    let written!: () => void
    const spy = vi.spyOn(store, 'putSnapshot').mockImplementation(() => new Promise<void>((r) => { written = r }))
    const done = rooms.closeAll(1012, 'Server restarting')
    await flush()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(s.closed).toBeNull()
    written()
    await done
    expect(s.closed).toEqual({ code: 1012, reason: 'Server restarting' })
  })

  describe('the reaction clip', () => {
    /** A piñata gift, burst by both: the room is at the reveal. */
    async function opened() {
      const g = await makeGift({ mode: 'pinata' })
      const giver = await join(g.id, 'g', KEY)
      const rec = await join(g.id, 'r')
      await vi.advanceTimersByTimeAsync(3000)
      for (let i = 0; i < 12; i++) {
        rec.emitJson({ t: 'swing', hit: true, power: 1 })
        await vi.advanceTimersByTimeAsync(400)
      }
      const last = (s: FakeSocket) => s.msgs().filter((m) => m.t === 'state').at(-1) as Extract<ServerMsg, { t: 'state' }>
      expect(last(rec).state.phase).toBe('reveal')
      return { g, giver, rec, last }
    }

    it('the giver hears "sending" from the recipient only, and "sent" from the upload only', async () => {
      const { g, giver, rec, last } = await opened()
      const watcher = await join(g.id, 'w')
      expect(watcher.msgs()[0]).toMatchObject({ t: 'welcome', you: 'spectator' })
      giver.emitJson({ t: 'clip', state: 'sending' })
      watcher.emitJson({ t: 'clip', state: 'sending' })
      await flush()
      expect(last(giver).state.clip).toBe('none')
      rec.emitJson({ t: 'clip', state: 'sending' })
      await flush()
      expect(last(giver).state.clip).toBe('sending')
      rec.emitJson({ t: 'clip', state: 'bogus' })
      rec.emitJson({ t: 'clip', state: 'sent' }) // a page cannot say so
      await flush()
      expect(last(giver).state.clip).toBe('sending')
      await rooms.clipArrived(g.id)
      expect(last(giver).state.clip).toBe('sent')
      expect(last(rec).state.clip).toBe('sent')
      // Written at once, not at the next periodic write.
      expect((await store.getSnapshot(g.id))?.clip).toBe('sent')
    })

    it('a recipient page that closes right after the upload: the giver is still told it arrived', async () => {
      const { g, giver, rec, last } = await opened()
      rec.emitJson({ t: 'clip', state: 'sending' })
      await flush()
      rec.disconnect()
      await flush()
      expect(last(giver).state.clip).toBe('none')
      await rooms.clipArrived(g.id)
      expect(last(giver).state.clip).toBe('sent')
    })

    it('a room loaded after the clip was stored reads it from the store, whatever its snapshot says', async () => {
      const { g, giver, rec } = await opened()
      giver.disconnect()
      rec.disconnect()
      await vi.advanceTimersByTimeAsync(61_000)
      expect(rooms.roomCount()).toBe(0)
      expect((await store.getSnapshot(g.id))?.clip).toBe('none')
      await rooms.clipArrived(g.id) // no room up: nothing to tell, nothing breaks
      await store.putReaction(g.id, ['data:image/jpeg;base64,AAAA'])
      const back = await join(g.id, 'g', KEY)
      expect(back.msgs()[0]).toMatchObject({ t: 'welcome', you: 'giver', state: { phase: 'opened', clip: 'sent' } })
    })

    it('a room loaded with no clip in the store says none', async () => {
      const { g, giver, rec } = await opened()
      giver.disconnect()
      rec.disconnect()
      await vi.advanceTimersByTimeAsync(61_000)
      const back = await join(g.id, 'g', KEY)
      expect(back.msgs()[0]).toMatchObject({ t: 'welcome', state: { clip: 'none' } })
    })

    it('a recipient whose page closes in mid-send: the giver is told it is not coming', async () => {
      const { giver, rec, last } = await opened()
      rec.emitJson({ t: 'clip', state: 'sending' })
      await flush()
      expect(last(giver).state.clip).toBe('sending')
      rec.disconnect()
      await flush()
      expect(last(giver).state.clip).toBe('none')
    })
  })
})
