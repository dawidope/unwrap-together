import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { STALE_AFTER_HIDDEN_MS, WELCOME_TIMEOUT_MS, connectRoom } from './socket'
import { useRoom } from './store'
import { roomEvents, type RoomEvent } from './events'
import { FRAME_ROLE_BYTE, VOICE_MARK, VOICE_ROLE_BYTE } from '../../shared/protocol'

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  binaryType = 'blob'
  sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  onerror: (() => void) | null = null
  readyState = 0
  constructor(public url: string) { FakeWebSocket.instances.push(this) }
  send(d: unknown) { this.sent.push(d) }
  close() { this.readyState = 3 }
  open() { this.readyState = 1; this.onopen?.() }
  serverSend(d: unknown) { this.onmessage?.({ data: typeof d === 'string' || d instanceof ArrayBuffer ? d : JSON.stringify(d) }) }
  serverClose(code: number) { this.readyState = 3; this.onclose?.({ code }) }
}

const Impl = FakeWebSocket as unknown as typeof WebSocket
const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
const connect = (extra: object = {}) =>
  connectRoom({ giftId: 'g 1', wsBase: 'ws://x', WebSocketImpl: Impl, ...extra })

const state = { giftId: 'g', phase: 'lobby' }
const welcome = { t: 'welcome', you: 'giver', state, gift: { id: 'g' } }

beforeEach(() => {
  vi.useFakeTimers()
  FakeWebSocket.instances = []
  useRoom.setState({ status: 'connecting', you: 'spectator', gift: undefined, room: undefined, error: undefined })
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn() })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('connectRoom', () => {
  it('sends hello with giver key', () => {
    connect({ giverKey: 'k' })
    const ws = last()
    expect(ws.url).toBe('ws://x/ws?gift=g%201')
    expect(ws.binaryType).toBe('arraybuffer')
    ws.open()
    const hello = JSON.parse(ws.sent[0] as string)
    expect(hello.t).toBe('hello')
    expect(hello.giverKey).toBe('k')
    expect(typeof hello.clientId).toBe('string')
  })

  it('says when the giver key is only remembered, and stores the giverElsewhere answer', () => {
    connect({ giverKey: 'k', remembered: true })
    last().open()
    expect(JSON.parse(last().sent[0] as string).remembered).toBe(true)
    last().serverSend({ ...welcome, you: 'spectator', giverElsewhere: true })
    expect(useRoom.getState()).toMatchObject({ status: 'open', you: 'spectator', giverElsewhere: true })
    last().serverSend(welcome)
    expect(useRoom.getState().giverElsewhere).toBe(false)
  })

  it('a key from a link is not marked remembered', () => {
    connect({ giverKey: 'k' })
    last().open()
    expect(JSON.parse(last().sent[0] as string).remembered).toBeUndefined()
  })

  it('backoff doubles to 4s', () => {
    connect()
    const delays = [250, 500, 1000, 2000, 4000, 4000]
    for (const d of delays) {
      const n = FakeWebSocket.instances.length
      last().serverClose(1006)
      vi.advanceTimersByTime(d - 1)
      expect(FakeWebSocket.instances.length).toBe(n)
      vi.advanceTimersByTime(1)
      expect(FakeWebSocket.instances.length).toBe(n + 1)
    }
  })

  it('reconnects immediately on 1012', () => {
    connect()
    const n = FakeWebSocket.instances.length
    last().serverClose(1012)
    vi.advanceTimersByTime(0)
    expect(FakeWebSocket.instances.length).toBe(n + 1)
  })

  it('4004 stops reconnecting', () => {
    connect()
    last().serverClose(4004)
    vi.advanceTimersByTime(10000)
    expect(FakeWebSocket.instances.length).toBe(1)
    expect(useRoom.getState().status).toBe('closed')
    expect(useRoom.getState().error).toBe('not_found')
  })

  it('binary frame becomes frame event with role', () => {
    connect()
    last().open()
    const events: RoomEvent[] = []
    roomEvents.on(e => events.push(e))
    const buf = new Uint8Array([1, 0xff, 0xd8, 0xff]).buffer
    last().serverSend(buf)
    expect(events).toHaveLength(1)
    const e = events[0] as Extract<RoomEvent, { t: 'frame' }>
    expect(e.t).toBe('frame')
    expect(e.role).toBe('recipient')
    expect(e.jpeg.size).toBe(3)
  })

  it('routes binary by its first byte: pictures and voice, each with whose it is', () => {
    connect()
    last().open()
    const events: RoomEvent[] = []
    roomEvents.on((e) => events.push(e))
    const send = (...b: number[]) => last().serverSend(new Uint8Array(b).buffer)
    send(FRAME_ROLE_BYTE.giver, 0xff, 0xd8)
    send(VOICE_ROLE_BYTE.giver, 1, 2, 3)
    send(VOICE_ROLE_BYTE.recipient, 0xff)
    send(FRAME_ROLE_BYTE.recipient, 0xff, 0xd8, 0xff, 0xe0)
    send(0x56, 9) // a client's voice mark, never sent by the server: nothing
    send(200, 1)
    expect(events.map((e) => [e.t, 'role' in e ? e.role : null])).toEqual([
      ['frame', 'giver'],
      ['voice', 'giver'],
      ['voice', 'recipient'],
      ['frame', 'recipient'],
    ])
    const v = events[1] as Extract<RoomEvent, { t: 'voice' }>
    expect([...v.ulaw]).toEqual([1, 2, 3])
    expect((events[3] as Extract<RoomEvent, { t: 'frame' }>).jpeg.size).toBe(4)
  })

  it('sends voice chunks as they are, only while open', () => {
    const c = connect()
    const chunk = new Uint8Array([VOICE_MARK, 0xff, 0x7f]).buffer
    c.sendVoice(chunk)
    expect(last().sent).toHaveLength(0)
    last().open()
    c.sendVoice(chunk)
    expect(last().sent[1]).toBe(chunk)
  })

  it('welcome and state update the store; others go to events; backoff resets', () => {
    connect()
    last().serverClose(1006)
    vi.advanceTimersByTime(250)
    last().open()
    last().serverSend(welcome)
    expect(useRoom.getState()).toMatchObject({ status: 'open', you: 'giver' })
    last().serverSend({ t: 'state', state: { ...state, phase: 'open' } })
    expect(useRoom.getState().room?.phase).toBe('open')
    last().serverClose(1006)
    const n = FakeWebSocket.instances.length
    vi.advanceTimersByTime(250)
    expect(FakeWebSocket.instances.length).toBe(n + 1)
  })

  it('not_found message closes; bad_message goes to events', () => {
    connect()
    const events: RoomEvent[] = []
    roomEvents.on(e => events.push(e))
    last().serverSend({ t: 'error', code: 'bad_message' })
    expect(events).toHaveLength(1)
    expect(useRoom.getState().error).toBeUndefined()
    last().serverSend({ t: 'error', code: 'not_found' })
    expect(useRoom.getState()).toMatchObject({ status: 'closed', error: 'not_found' })
  })

  it('send drops while not open; close is final', () => {
    const c = connect()
    c.send({ t: 'react', emoji: 'x' })
    expect(last().sent).toHaveLength(0)
    last().open()
    c.send({ t: 'react', emoji: 'x' })
    expect(last().sent).toHaveLength(2)
    c.close()
    last().serverClose(1006)
    vi.advanceTimersByTime(10000)
    expect(FakeWebSocket.instances.length).toBe(1)
    expect(document.removeEventListener).toHaveBeenCalled()
  })

  it('visibility change reconnects now while closed', () => {
    connect()
    const handler = (document.addEventListener as ReturnType<typeof vi.fn>).mock.calls[0][1]
    last().serverClose(1006)
    expect(FakeWebSocket.instances.length).toBe(1)
    handler()
    expect(FakeWebSocket.instances.length).toBe(2)
    last().open()
    last().serverSend(welcome)
    vi.advanceTimersByTime(10000)
    expect(FakeWebSocket.instances.length).toBe(2)
  })

  it('reconnects after a long hidden period', () => {
    connect()
    const first = last()
    first.open()
    first.serverSend(welcome)
    const doc = document as unknown as { visibilityState: string }
    const handler = (document.addEventListener as ReturnType<typeof vi.fn>).mock.calls[0][1]

    // A short look away keeps the socket.
    doc.visibilityState = 'hidden'
    handler()
    vi.advanceTimersByTime(STALE_AFTER_HIDDEN_MS - 1000)
    doc.visibilityState = 'visible'
    handler()
    expect(FakeWebSocket.instances.length).toBe(1)

    // A long one does not trust it: a new socket says hello, and the old one goes once the new one is welcomed.
    doc.visibilityState = 'hidden'
    handler()
    vi.advanceTimersByTime(STALE_AFTER_HIDDEN_MS + 1000)
    doc.visibilityState = 'visible'
    handler()
    expect(FakeWebSocket.instances.length).toBe(2)
    expect(useRoom.getState().status).toBe('connecting')
    const fresh = last()
    expect(first.readyState).toBe(1)
    fresh.open()
    expect(JSON.parse(fresh.sent[0] as string).t).toBe('hello')
    fresh.serverSend({ ...welcome, state: { ...state, phase: 'open' } })
    expect(first.readyState).toBe(3)
    expect(useRoom.getState()).toMatchObject({ status: 'open', room: { phase: 'open' } })
    // Whatever the old socket still says is not heard, and sends go to the new one.
    first.serverSend({ t: 'state', state: { ...state, phase: 'lobby' } })
    expect(useRoom.getState().room?.phase).toBe('open')
    first.onclose?.({ code: 1006 })
    vi.advanceTimersByTime(10000)
    expect(FakeWebSocket.instances.length).toBe(2)
  })

  it("retries when welcome doesn't arrive", () => {
    connect()
    const first = last()
    first.open()
    vi.advanceTimersByTime(WELCOME_TIMEOUT_MS - 1)
    expect(first.readyState).toBe(1)
    vi.advanceTimersByTime(1)
    expect(first.readyState).toBe(3)
    expect(useRoom.getState().status).toBe('closed')
    // The usual backoff, and the next try has its own deadline.
    vi.advanceTimersByTime(250)
    expect(FakeWebSocket.instances.length).toBe(2)
    last().open()
    last().serverSend(welcome)
    vi.advanceTimersByTime(WELCOME_TIMEOUT_MS * 2)
    expect(FakeWebSocket.instances.length).toBe(2)
    expect(useRoom.getState().status).toBe('open')
    // A socket that never even opens is given up on too.
    last().serverClose(1006)
    vi.advanceTimersByTime(250)
    const stuck = last()
    expect(FakeWebSocket.instances.length).toBe(3)
    vi.advanceTimersByTime(WELCOME_TIMEOUT_MS)
    expect(stuck.readyState).toBe(3)
    vi.advanceTimersByTime(500)
    expect(FakeWebSocket.instances.length).toBe(4)
  })
})
