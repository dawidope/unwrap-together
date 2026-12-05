import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Rooms, type SocketLike } from './rooms.ts'
import { MemoryStore } from './store.ts'
import { sha256Hex } from '../shared/ids.ts'
import type { GiftRecord } from './gift.ts'
import type { ServerMsg } from '../shared/protocol.ts'
import { MAX_FRAMES_PER_SEC, MAX_RTC_CHARS, MAX_RTC_PER_SEC } from '../shared/rules.ts'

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

async function join(id: string, clientId: string, giverKey?: string) {
  const s = new FakeSocket()
  const p = rooms.attach(id, s)
  s.emitJson({ t: 'hello', clientId, giverKey })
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
})
