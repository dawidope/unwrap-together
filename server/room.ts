import type { ClientMsg, ClipState, Phase, Role, RoomState, ServerMsg, TailPoint } from '../shared/protocol.ts'
import {
  TILE_COUNT, PEEL_REVEAL_RATIO, RIBBON_THRESHOLD, RIBBON_HOLD_MS, PULL_STALE_MS,
  PINATA_HP, SWING_COOLDOWN_MS, PINATA_INTRO_MS, damageFor, clamp01, clampUnit,
} from '../shared/rules.ts'
import { hashString } from '../shared/rng.ts'
import { toPublic, type GiftRecord } from './gift.ts'

export interface RoomSnapshot { phase: Phase; peeled: number[]; damage: number; hits: number; updatedAt: number; clip?: ClipState }
export type Audience = 'all' | 'others' | 'self'
export interface Outgoing { to: Audience; msg: ServerMsg }
export interface RoomDeps { now(): number; random(): number }

/** Reserved client id the demo elf uses when it sends messages as the giver. */
export const BOT_CLIENT_ID = 'bot'

type SeatRole = 'giver' | 'recipient'
interface Seat { clientId: string | null; connected: boolean }
interface Pull { value: number; at: number }

/** How far from the box's middle, and how high above the floor, a hand on the ribbon can be said to be. */
const TAIL_REACH = 2

/**
 * A client's word for where its tail end is, made safe to pass on: three
 * finite numbers, brought into the space round the box. Anything else is no
 * position at all (the pull itself still counts).
 */
function tailPoint(p: unknown): TailPoint | undefined {
  if (!Array.isArray(p) || p.length !== 3) return undefined
  for (const v of p) if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  const within = (v: number, lo: number) => Math.min(TAIL_REACH, Math.max(lo, v))
  return [within(p[0], -TAIL_REACH), within(p[1], 0), within(p[2], -TAIL_REACH)]
}

export class Room {
  readonly gift: GiftRecord
  dirty = false
  onOpened?: (at: string) => void

  private deps: RoomDeps
  private phase: Phase
  private peeled: number[] = []
  private peeledSet = new Set<number>()
  private damage = 0
  private hits = 0
  private seats: Record<SeatRole, Seat> = {
    giver: { clientId: null, connected: false },
    recipient: { clientId: null, connected: false },
  }
  private connected = new Set<string>()
  private bot = false
  private ribbon: Record<SeatRole, Pull> = { giver: { value: 0, at: 0 }, recipient: { value: 0, at: 0 } }
  private heldSince: number | null = null
  private lastSwingAt = -Infinity
  private togetherElapsed = 0
  private lastTickAt: number
  private clip: ClipState = 'none'

  constructor(gift: GiftRecord, deps: RoomDeps, snapshot?: RoomSnapshot | null) {
    this.gift = gift
    this.deps = deps
    this.phase = 'lobby'
    if (snapshot) {
      this.phase = snapshot.phase
      for (const id of snapshot.peeled) this.addTile(id)
      this.damage = snapshot.damage
      this.hits = snapshot.hits
      // A clip that arrived stays arrived. One that was only on its way when the room was put away is
      // not known to be: the recipient's page says so again when it comes back, if it still is.
      if (snapshot.clip === 'sent') this.clip = 'sent'
    }
    if (gift.status === 'opened') this.phase = 'opened'
    this.lastTickAt = deps.now()
  }

  roleOf(clientId: string): Role {
    if (this.bot && clientId === BOT_CLIENT_ID) return 'giver'
    if (this.seats.giver.clientId === clientId) return 'giver'
    if (this.seats.recipient.clientId === clientId) return 'recipient'
    return 'spectator'
  }

  /** The client id that holds a seat (connected or not), or null; the elf is not a holder. */
  holder(role: SeatRole): string | null {
    return this.seats[role].clientId
  }

  /** What a client is told when it comes in, or when its seat changes under it. */
  welcome(clientId: string): ServerMsg {
    return { t: 'welcome', you: this.roleOf(clientId), state: this.state(), gift: toPublic(this.gift) }
  }

  join(clientId: string, giverKeyValid: boolean, o: { remembered?: boolean } = {}): { role: Role; out: Outgoing[] } {
    const role: SeatRole = giverKeyValid ? 'giver' : 'recipient'
    const giver = this.seats.giver
    if (role === 'giver' && o.remembered && giver.connected && giver.clientId !== clientId) {
      // A second tab on the giver's own device (it only remembers the key): it would leave the
      // recipient's seat empty and push the giver's tab out. It waits to be told which side it is.
      this.connected.add(clientId)
      return { role: 'spectator', out: [{ to: 'self', msg: { t: 'welcome', you: 'spectator', state: this.state(), gift: toPublic(this.gift), giverElsewhere: true } }] }
    }
    const held = this.seats.recipient
    if (role === 'recipient' && this.phase !== 'lobby' && held.connected && held.clientId !== clientId) {
      // opening already started: later guests only watch
      this.connected.add(clientId)
      return { role: 'spectator', out: [{ to: 'self', msg: { t: 'welcome', you: 'spectator', state: this.state(), gift: toPublic(this.gift) } }] }
    }
    const other: SeatRole = role === 'giver' ? 'recipient' : 'giver'
    if (this.seats[other].clientId === clientId) this.seats[other] = { clientId: null, connected: false }
    this.seats[role] = { clientId, connected: true }
    this.connected.add(clientId)
    if (role === 'giver') this.bot = false
    const out: Outgoing[] = []
    this.advance(out)
    if (!out.some((o) => o.msg.t === 'state')) out.push(this.stateMsg())
    // welcome first so the joiner has a baseline, then the broadcast
    out.unshift({ to: 'self', msg: { t: 'welcome', you: role, state: this.state(), gift: toPublic(this.gift) } })
    return { role, out }
  }

  leave(clientId: string): Outgoing[] {
    this.connected.delete(clientId)
    this.heldSince = null
    for (const r of ['giver', 'recipient'] as const) {
      if (this.seats[r].clientId === clientId) this.seats[r].connected = false
    }
    // Whoever was sending the clip has gone: the giver is not left waiting for it. (A page that only
    // lost its line for a moment says "sending" again when it is back.)
    if (this.clip === 'sending' && this.seats.recipient.clientId === clientId) {
      this.clip = 'none'
      this.dirty = true
    }
    return [this.stateMsg()]
  }

  setBot(on: boolean): Outgoing[] {
    this.bot = on
    const out: Outgoing[] = []
    this.advance(out)
    if (!out.some((o) => o.msg.t === 'state')) out.push(this.stateMsg())
    return out
  }

  isEmpty(): boolean {
    return this.connected.size === 0
  }

  handle(clientId: string, msg: ClientMsg): Outgoing[] {
    const role = this.roleOf(clientId)
    const out: Outgoing[] = []
    switch (msg.t) {
      case 'react': {
        if (typeof msg.emoji !== 'string' || msg.emoji.length === 0 || msg.emoji.length > 8) return out
        out.push({ to: 'others', msg: { t: 'react', role, emoji: msg.emoji } })
        return out
      }
      case 'pull': {
        if (role === 'spectator' || this.gift.mode !== 'box' || this.phase !== 'together' || this.paused()) return out
        if (typeof msg.amount !== 'number' || !Number.isFinite(msg.amount)) return out
        const value = clamp01(msg.amount)
        this.ribbon[role] = { value, at: this.deps.now() }
        // Where their hand has the ribbon is only a picture for the other screens: passed on, never kept.
        const p = tailPoint(msg.p)
        out.push({ to: 'others', msg: p ? { t: 'pull', role, amount: value, p } : { t: 'pull', role, amount: value } })
        this.advance(out)
        return out
      }
      case 'peel': {
        if (role !== 'recipient' || this.gift.mode !== 'box' || this.phase !== 'open' || this.paused()) return out
        if (!Array.isArray(msg.tiles)) return out
        const added: number[] = []
        for (const id of msg.tiles) if (this.addTile(id)) added.push(id)
        if (added.length === 0) return out
        this.dirty = true
        out.push({ to: 'others', msg: { t: 'peel', tiles: added } })
        this.advance(out)
        return out
      }
      case 'rope': {
        if (role !== 'giver' || this.gift.mode !== 'pinata' || this.phase !== 'open' || this.paused()) return out
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return out
        out.push({ to: 'others', msg: { t: 'rope', x: clampUnit(msg.x), y: clampUnit(msg.y) } })
        return out
      }
      case 'swing': {
        if (role !== 'recipient' || this.gift.mode !== 'pinata' || this.phase !== 'open' || this.paused()) return out
        if (typeof msg.hit !== 'boolean' || !Number.isFinite(msg.power)) return out
        const now = this.deps.now()
        if (now - this.lastSwingAt < SWING_COOLDOWN_MS) return out
        this.lastSwingAt = now
        const damage = damageFor(msg.hit, msg.power)
        if (damage > 0) {
          this.damage += damage
          this.hits += 1
          this.dirty = true
          const crackSeed = Math.floor(this.deps.random() * 2 ** 31)
          out.push({ to: 'all', msg: { t: 'hit', damage, total: this.damage, crackSeed } })
        } else {
          out.push({ to: 'all', msg: { t: 'miss' } })
        }
        this.advance(out)
        return out
      }
      case 'clip': {
        // Only the one whose reaction it is, only once the gift is open, and never in a demo (nothing is uploaded there).
        if (role !== 'recipient' || this.gift.demo || (this.phase !== 'reveal' && this.phase !== 'opened')) return out
        // "Sent" is not a client's to say: the room hears it from the upload itself (`clipArrived`).
        if (msg.state !== 'none' && msg.state !== 'sending') return out
        // There is one reaction per gift: once it has arrived, that is how it stays.
        if (this.clip === 'sent' || this.clip === msg.state) return out
        this.clip = msg.state
        this.dirty = true
        out.push(this.stateMsg())
        return out
      }
      default:
        return out // hello, revealed: nothing to do
    }
  }

  /**
   * The reaction clip is stored (the API says so, or the store did when the room was loaded): from
   * now on the room says `sent`, whatever the recipient's page went on to do. Nothing in a demo.
   */
  clipArrived(): Outgoing[] {
    if (this.gift.demo || this.clip === 'sent') return []
    this.clip = 'sent'
    this.dirty = true
    return [this.stateMsg()]
  }

  tick(): Outgoing[] {
    const now = this.deps.now()
    const dt = now - this.lastTickAt
    this.lastTickAt = now
    const out: Outgoing[] = []
    if (this.phase === 'together' && this.gift.mode === 'pinata' && !this.paused()) this.togetherElapsed += dt
    this.advance(out)
    return out
  }

  state(): RoomState {
    return {
      giftId: this.gift.id, mode: this.gift.mode, phase: this.phase, paused: this.paused(),
      seats: { giver: this.filled('giver'), recipient: this.filled('recipient') },
      ribbon: { giver: this.pullValue('giver'), recipient: this.pullValue('recipient') },
      peeled: [...this.peeled],
      pinata: { damage: this.damage, hits: this.hits, hp: PINATA_HP, burstSeed: hashString(this.gift.id) },
      bot: this.bot,
      clip: this.clip,
    }
  }

  snapshot(): RoomSnapshot {
    return { phase: this.phase, peeled: [...this.peeled], damage: this.damage, hits: this.hits, updatedAt: this.deps.now(), clip: this.clip }
  }

  // --- internals ---

  private stateMsg(): Outgoing {
    return { to: 'all', msg: { t: 'state', state: this.state() } }
  }

  private addTile(id: number): boolean {
    if (!Number.isInteger(id) || id < 0 || id >= TILE_COUNT || this.peeledSet.has(id)) return false
    this.peeledSet.add(id)
    this.peeled.push(id)
    return true
  }

  /** Seat has a connected human (the bot counts for the giver seat). */
  private filled(role: SeatRole): boolean {
    return this.seats[role].connected || (role === 'giver' && this.bot)
  }

  private paused(): boolean {
    if (this.phase !== 'together' && this.phase !== 'open') return false
    return !this.filled('giver') || !this.filled('recipient')
  }

  private pullValue(role: SeatRole): number {
    const p = this.ribbon[role]
    return this.deps.now() - p.at > PULL_STALE_MS ? 0 : p.value
  }

  private setPhase(phase: Phase, out: Outgoing[]): void {
    this.phase = phase
    this.dirty = true
    out.push(this.stateMsg())
  }

  /** Evaluates phase transitions; appends a state broadcast per transition. */
  private advance(out: Outgoing[]): void {
    const now = this.deps.now()
    if (this.phase === 'lobby' && this.filled('giver') && this.filled('recipient')) {
      this.togetherElapsed = 0
      this.lastTickAt = now
      this.heldSince = null
      this.setPhase('together', out)
    }
    if (this.phase === 'together' && !this.paused()) {
      if (this.gift.mode === 'box') {
        const ok = this.pullValue('giver') >= RIBBON_THRESHOLD && this.pullValue('recipient') >= RIBBON_THRESHOLD
        if (!ok) this.heldSince = null
        else {
          this.heldSince ??= now
          if (now - this.heldSince >= RIBBON_HOLD_MS) this.setPhase('open', out)
        }
      } else if (this.togetherElapsed >= PINATA_INTRO_MS) {
        this.setPhase('open', out)
      }
    }
    if (this.phase === 'open') {
      if (this.gift.mode === 'box' && this.peeled.length / TILE_COUNT >= PEEL_REVEAL_RATIO) {
        this.enterReveal(out)
      } else if (this.gift.mode === 'pinata' && this.damage >= PINATA_HP) {
        out.push({ to: 'all', msg: { t: 'burst', seed: hashString(this.gift.id) } })
        this.enterReveal(out)
      }
    }
  }

  private enterReveal(out: Outgoing[]): void {
    this.setPhase('reveal', out)
    this.onOpened?.(new Date(this.deps.now()).toISOString())
  }
}
