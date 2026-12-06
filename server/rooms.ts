import type { ClientMsg, ServerMsg } from '../shared/protocol.ts'
import { FRAME_ROLE_BYTE, VOICE_MARK, VOICE_ROLE_BYTE } from '../shared/protocol.ts'
import { MAX_FRAME_BYTES, MAX_FRAMES_PER_SEC, MAX_MSGS_PER_SEC, MAX_MSG_BURST, MAX_RTC_CHARS, MAX_RTC_PER_SEC, MAX_VOICE_BYTES, MAX_VOICE_PER_SEC } from '../shared/rules.ts'
import { GIFT_ID_RE, sha256Hex } from '../shared/ids.ts'
import { cleanRtcSignal } from '../shared/rtc.ts'
import { BOT_CLIENT_ID, Room, type Outgoing } from './room.ts'
import { ElfBot } from './elf.ts'
import type { Store } from './store.ts'

export interface SocketLike {
  send(data: string | Uint8Array): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'message', fn: (e: { data: string | ArrayBuffer | Uint8Array | Blob }) => void): void
  addEventListener(type: 'close', fn: () => void): void
}

export interface RoomsDeps {
  store: Store
  now(): number
  random(): number
  setInterval: typeof setInterval
  clearInterval?: typeof clearInterval
  setTimeout?: typeof setTimeout
  clearTimeout?: typeof clearTimeout
}

const HELLO_TIMEOUT_MS = 5000
const TICK_MS = 100
const PERSIST_EVERY_MS = 5000
const EMPTY_DROP_MS = 60_000

interface Client {
  socket: SocketLike
  clientId: string | null
  frameTimes: number[]
  voiceTimes: number[]
  rtcTimes: number[]
  /** Messages in words this socket may still send (a token bucket), and when that was last topped up. */
  words: number
  wordsAt: number
}

interface Entry {
  room: Room
  clients: Set<Client>
  bot: ElfBot | null
  interval: ReturnType<typeof setInterval>
  dropTimer: ReturnType<typeof setTimeout> | null
  lastPhase: string
  lastPersistAt: number
}

const sendJson = (s: SocketLike, msg: ServerMsg) => {
  try { s.send(JSON.stringify(msg)) } catch { /* socket gone */ }
}

export class Rooms {
  private entries = new Map<string, Entry>()
  private loading = new Map<string, Promise<Entry | null>>()
  private sockets = new Set<SocketLike>()

  private deps: RoomsDeps

  constructor(deps: RoomsDeps) {
    this.deps = deps
  }

  roomCount(): number {
    return this.entries.size
  }

  /** Writes every room's snapshot, then closes every socket. */
  async closeAll(code: number, reason: string): Promise<void> {
    await Promise.all([...this.entries.values()].map((e) => this.persist(e)))
    for (const s of [...this.sockets]) {
      try { s.close(code, reason) } catch { /* already closed */ }
    }
  }

  /**
   * The reaction clip of this gift has just been stored (the API calls this): its room, if one is up
   * or coming up, says `sent` to everyone in it and writes that down. A room loaded later reads it
   * from the store (see `load`).
   */
  async clipArrived(giftId: string): Promise<void> {
    const entry = this.entries.get(giftId) ?? (await this.loading.get(giftId)?.catch(() => null))
    if (!entry) return
    const out = entry.room.clipArrived()
    if (out.length === 0) return
    this.route(entry, null, out)
    await this.persist(entry)
  }

  attach(giftId: string | null, socket: SocketLike): Promise<void> {
    this.sockets.add(socket)
    return new Promise<void>((resolve) => {
      const client: Client = { socket, clientId: null, frameTimes: [], voiceTimes: [], rtcTimes: [], words: MAX_MSG_BURST, wordsAt: this.deps.now() }
      let entry: Entry | null = null
      let closed = false
      let queue: Promise<void> = Promise.resolve()
      const setT = this.deps.setTimeout ?? setTimeout
      const clearT = this.deps.clearTimeout ?? clearTimeout
      const helloTimer = setT(() => {
        if (client.clientId === null) {
          socket.close(4000, 'hello timeout')
          resolve()
        }
      }, HELLO_TIMEOUT_MS)

      const onClose = () => {
        closed = true
        clearT(helloTimer)
        this.sockets.delete(socket)
        if (entry) this.leave(entry, client)
        resolve()
      }

      const process = async (raw: string | ArrayBuffer | Uint8Array | Blob) => {
        if (closed) return
        if (typeof raw !== 'string') {
          const bin = typeof Blob !== 'undefined' && raw instanceof Blob ? await raw.arrayBuffer() : raw
          if (!entry || client.clientId === null) return
          const bytes = new Uint8Array(bin as ArrayBuffer)
          // A voice chunk starts with its mark; anything else is a flipbook frame (a JPEG starts 0xFF).
          if (bytes[0] === VOICE_MARK) this.relayVoice(entry, client, bytes)
          else this.relayFrame(entry, client, bytes)
          return
        }
        const data = raw
        let msg: ClientMsg
        try { msg = JSON.parse(data) } catch { sendJson(socket, { t: 'error', code: 'bad_message' }); return }
        if (typeof msg !== 'object' || msg === null || typeof msg.t !== 'string') {
          sendJson(socket, { t: 'error', code: 'bad_message' })
          return
        }
        if (client.clientId === null) {
          if (msg.t !== 'hello' || typeof msg.clientId !== 'string' || msg.clientId === '' || msg.clientId === BOT_CLIENT_ID) {
            sendJson(socket, { t: 'error', code: 'bad_message' })
            return
          }
          clearT(helloTimer)
          const gift = giftId && GIFT_ID_RE.test(giftId) ? await this.deps.store.getGift(giftId) : null
          if (!gift) {
            sendJson(socket, { t: 'error', code: 'not_found' })
            socket.close(4004, 'not found')
            resolve()
            return
          }
          const e = await this.load(gift.id)
          if (closed || !e) {
            if (e) this.scheduleDrop(e)
            resolve()
            return
          }
          client.clientId = msg.clientId
          const valid = typeof msg.giverKey === 'string' && (await sha256Hex(msg.giverKey)) === e.room.gift.giverKeyHash
          if (closed) { this.scheduleDrop(e); resolve(); return }
          entry = e
          this.join(e, client, valid, msg.remembered === true)
          resolve()
          return
        }
        if (!entry || msg.t === 'hello') return
        if (msg.t === 'rtc') {
          this.relayRtc(entry, client, data.length, msg.data)
          return
        }
        this.route(entry, client, entry.room.handle(client.clientId, msg))
        this.afterActivity(entry)
      }

      socket.addEventListener('message', (e) => {
        // A socket that talks faster than any person's hands is not listened to: the message is dropped here,
        // before it is queued, parsed or answered, so a flood changes nothing and costs nothing to speak of.
        if (typeof e.data === 'string' && !this.mayTalk(client)) return
        queue = queue.then(() => process(e.data)).catch(() => {
          if (client.clientId === null && !closed) {
            try { socket.close(1011, 'Server error') } catch { /* already closed */ }
            resolve()
          }
        })
      })
      socket.addEventListener('close', onClose)
    })
  }

  // --- internals ---

  private load(giftId: string): Promise<Entry | null> {
    const existing = this.entries.get(giftId)
    if (existing) return Promise.resolve(existing)
    let p = this.loading.get(giftId)
    if (!p) {
      p = (async () => {
        const gift = await this.deps.store.getGift(giftId)
        if (!gift) return null
        const snap = await this.deps.store.getSnapshot(giftId)
        const room = new Room(gift, { now: this.deps.now, random: this.deps.random }, snap)
        // The clip may have been stored while no room was up (or after its last snapshot): the store knows.
        if (gift.status === 'opened' && !gift.demo && (await this.deps.store.hasReaction(giftId).catch(() => false))) room.clipArrived()
        const entry: Entry = {
          room, clients: new Set(), bot: null, dropTimer: null,
          lastPhase: room.state().phase, lastPersistAt: this.deps.now(),
          interval: this.deps.setInterval(() => this.tick(entry), TICK_MS),
        }
        room.onOpened = (at) => {
          void this.deps.store.markOpened(giftId, at).catch(() => {})
          this.persist(entry)
        }
        this.entries.set(giftId, entry)
        return entry
      })().finally(() => this.loading.delete(giftId))
      this.loading.set(giftId, p)
    }
    return p
  }

  private join(entry: Entry, client: Client, giverKeyValid: boolean, remembered = false): void {
    if (entry.dropTimer) {
      (this.deps.clearTimeout ?? clearTimeout)(entry.dropTimer)
      entry.dropTimer = null
    }
    // Seat the elf before the join (unless the joiner is the real giver), so the very first
    // welcome of a demo gift already shows the giver seat held: no lobby blink for the judge.
    if (!giverKeyValid) this.syncBot(entry, null)
    // Who sits where before: a newcomer may take somebody's seat (the newest connection wins it).
    const before = new Map<Client, string>()
    for (const c of entry.clients) if (c.clientId !== null) before.set(c, entry.room.roleOf(c.clientId))
    const holders = { giver: entry.room.holder('giver'), recipient: entry.room.holder('recipient') }
    entry.clients.add(client)
    const { out } = entry.room.join(client.clientId!, giverKeyValid, { remembered })
    this.route(entry, client, out)
    this.syncBot(entry, client)
    // Whoever lost (or changed) a seat is told, with a fresh welcome: otherwise it would go on acting a part the room no longer gives it.
    for (const [c, role] of before) {
      if (entry.clients.has(c) && entry.room.roleOf(c.clientId!) !== role) sendJson(c.socket, entry.room.welcome(c.clientId!))
    }
    // A seat that changed hands (the same person on another device, say): the other seat's call was
    // with the old holder, so it hangs up now rather than waiting for the call to notice.
    for (const role of ['giver', 'recipient'] as const) {
      const was = holders[role]
      if (was === null || was === entry.room.holder(role)) continue
      this.sendToSeat(entry, role === 'giver' ? 'recipient' : 'giver', { t: 'rtc', data: { kind: 'bye' } })
    }
    this.afterActivity(entry)
  }

  /** Elf holds the giver seat only on a demo gift with no human giver; drop it once the Room clears the bot. */
  private syncBot(entry: Entry, from: Client | null): void {
    const room = entry.room
    const st = room.state()
    if (!st.bot) entry.bot = null
    if (room.gift.demo && !st.bot && !st.seats.giver) {
      entry.bot = new ElfBot(room.gift.mode, this.deps.now)
      this.route(entry, from, room.setBot(true))
    }
  }

  private leave(entry: Entry, client: Client): void {
    entry.clients.delete(client)
    if (client.clientId === null) return
    const stillThere = [...entry.clients].some((c) => c.clientId === client.clientId)
    if (stillThere) return
    this.route(entry, null, entry.room.leave(client.clientId))
    this.syncBot(entry, null)
    this.afterActivity(entry)
    this.scheduleDrop(entry)
  }

  private scheduleDrop(entry: Entry): void {
    if (entry.dropTimer || !entry.room.isEmpty()) return
    this.persist(entry)
    entry.dropTimer = (this.deps.setTimeout ?? setTimeout)(() => {
      entry.dropTimer = null
      if (!entry.room.isEmpty()) return
      this.persist(entry)
      ;(this.deps.clearInterval ?? clearInterval)(entry.interval)
      this.entries.delete(entry.room.gift.id)
    }, EMPTY_DROP_MS)
  }

  private tick(entry: Entry): void {
    const room = entry.room
    this.route(entry, null, room.tick())
    if (entry.bot) {
      for (const msg of entry.bot.step(room.state())) this.route(entry, null, room.handle(BOT_CLIENT_ID, msg))
    }
    this.afterActivity(entry)
  }

  private route(entry: Entry, sender: Client | null, out: Outgoing[]): void {
    for (const o of out) {
      const data = JSON.stringify(o.msg)
      for (const c of entry.clients) {
        if (o.to === 'self' ? c !== sender : o.to === 'others' ? c === sender : false) continue
        try { c.socket.send(data) } catch { /* socket gone */ }
      }
    }
  }

  /** Takes one message off what this socket may still say. False if it has said too much too fast. */
  private mayTalk(client: Client): boolean {
    const now = this.deps.now()
    client.words = Math.min(MAX_MSG_BURST, client.words + (Math.max(0, now - client.wordsAt) * MAX_MSGS_PER_SEC) / 1000)
    client.wordsAt = now
    if (client.words < 1) return false
    client.words -= 1
    return true
  }

  private relayFrame(entry: Entry, client: Client, bytes: Uint8Array): void {
    const role = entry.room.roleOf(client.clientId!)
    if (role === 'spectator') return
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FRAME_BYTES) return
    const now = this.deps.now()
    client.frameTimes = client.frameTimes.filter((t) => now - t < 1000)
    if (client.frameTimes.length >= MAX_FRAMES_PER_SEC) return
    client.frameTimes.push(now)
    const out = new Uint8Array(bytes.byteLength + 1)
    out[0] = FRAME_ROLE_BYTE[role]
    out.set(bytes, 1)
    this.sendBinaryToSeat(entry, role === 'giver' ? 'recipient' : 'giver', out, client)
  }

  /**
   * A chunk of one seat holder's voice, while the call cannot go device to device: to the other seat
   * holder only (never a spectator, never the elf), with the mark swapped for whose voice it is. Its own
   * budget, apart from the flipbook's and from the words'; past it, a chunk is dropped without a word.
   * Nothing of it is kept or logged.
   */
  private relayVoice(entry: Entry, client: Client, bytes: Uint8Array): void {
    const role = entry.room.roleOf(client.clientId!)
    if (role === 'spectator') return
    if (bytes.byteLength < 2 || bytes.byteLength > MAX_VOICE_BYTES) return
    const now = this.deps.now()
    client.voiceTimes = client.voiceTimes.filter((t) => now - t < 1000)
    if (client.voiceTimes.length >= MAX_VOICE_PER_SEC) return
    client.voiceTimes.push(now)
    const out = bytes.slice()
    out[0] = VOICE_ROLE_BYTE[role]
    this.sendBinaryToSeat(entry, role === 'giver' ? 'recipient' : 'giver', out, client)
  }

  /** Binary to every socket of whoever holds `seat`, except the sender's own. */
  private sendBinaryToSeat(entry: Entry, seat: 'giver' | 'recipient', out: Uint8Array, from: Client): void {
    for (const c of entry.clients) {
      if (c !== from && c.clientId !== null && entry.room.roleOf(c.clientId) === seat) {
        try { c.socket.send(out) } catch { /* socket gone */ }
      }
    }
  }

  /**
   * WebRTC signalling: from one seat holder to the other, and to nobody else (not spectators, not the
   * elf, which has no socket). Size-capped, rate-limited per sender, rebuilt from known fields, never kept.
   * The call it sets up runs device to device; no picture or sound ever comes through here (when it
   * cannot, the flipbook and the voice come as binary messages: relayFrame, relayVoice).
   */
  private relayRtc(entry: Entry, client: Client, chars: number, data: unknown): void {
    const role = entry.room.roleOf(client.clientId!)
    if (role === 'spectator' || chars > MAX_RTC_CHARS) return
    const now = this.deps.now()
    client.rtcTimes = client.rtcTimes.filter((t) => now - t < 1000)
    if (client.rtcTimes.length >= MAX_RTC_PER_SEC) return
    client.rtcTimes.push(now)
    const signal = cleanRtcSignal(data)
    if (!signal) return
    const other = role === 'giver' ? 'recipient' : 'giver'
    this.sendToSeat(entry, other, { t: 'rtc', data: signal }, client.clientId)
  }

  /** To every socket of whoever holds `seat` (never the elf, which has none), except `not`. */
  private sendToSeat(entry: Entry, seat: 'giver' | 'recipient', msg: ServerMsg, not: string | null = null): void {
    const out = JSON.stringify(msg)
    for (const c of entry.clients) {
      if (c.clientId !== null && c.clientId !== not && entry.room.roleOf(c.clientId) === seat) {
        try { c.socket.send(out) } catch { /* socket gone */ }
      }
    }
  }

  /** Writes the room's snapshot. The promise never rejects: a failed write is retried on a later tick. */
  private persist(entry: Entry): Promise<void> {
    const room = entry.room
    const prevPhase = entry.lastPhase
    entry.lastPhase = room.state().phase
    entry.lastPersistAt = this.deps.now()
    room.dirty = false
    return this.deps.store.putSnapshot(room.gift.id, room.snapshot()).catch(() => {
      room.dirty = true // retry on the next tick
      entry.lastPhase = prevPhase
      entry.lastPersistAt = 0
    })
  }

  private afterActivity(entry: Entry): void {
    const room = entry.room
    if (!room.dirty) return
    if (room.state().phase !== entry.lastPhase || this.deps.now() - entry.lastPersistAt >= PERSIST_EVERY_MS) {
      this.persist(entry)
    }
  }
}

