import { describe, it, expect, vi } from 'vitest'
import { Room, type RoomDeps, type RoomSnapshot, type Outgoing } from './room.ts'
import type { GiftRecord } from './gift.ts'
import { mulberry32, hashString } from '../shared/rng.ts'
import { TILE_COUNT } from '../shared/rules.ts'

function gift(over: Partial<GiftRecord> = {}): GiftRecord {
  return {
    id: 'g1', mode: 'box', look: 'kraft-ink', from: 'A', to: 'B', message: 'hi',
    giverKeyHash: 'h', createdAt: '2026-12-05T00:00:00.000Z', status: 'wrapped', ...over,
  }
}

function setup(over: Partial<GiftRecord> = {}, snap?: RoomSnapshot | null) {
  const clock = { t: 0 }
  const deps: RoomDeps = { now: () => clock.t, random: mulberry32(1) }
  const room = new Room(gift(over), deps, snap)
  return { room, clock }
}

function both(room: Room) {
  room.join('G', true)
  room.join('R', false)
}

function toOpen(over: Partial<GiftRecord>) {
  const s = setup(over)
  both(s.room)
  if (over.mode === 'pinata') {
    s.clock.t = 3000
    s.room.tick()
  } else {
    for (const t of [0, 250, 500]) {
      s.clock.t = t
      s.room.handle('G', { t: 'pull', amount: 1 })
      s.room.handle('R', { t: 'pull', amount: 1 })
    }
  }
  expect(s.room.state().phase).toBe('open')
  return s
}

const types = (o: Outgoing[]) => o.map((x) => x.msg.t)

describe('Room', () => {
  it('both seats move lobby to together', () => {
    const { room } = setup()
    expect(room.state().phase).toBe('lobby')
    const a = room.join('G', true)
    expect(a.role).toBe('giver')
    expect(room.state().phase).toBe('lobby')
    expect(a.out[0]).toMatchObject({ to: 'self', msg: { t: 'welcome', you: 'giver' } })
    const b = room.join('R', false)
    expect(b.role).toBe('recipient')
    expect(room.state().phase).toBe('together')
    expect(b.out.some((o) => o.to === 'all' && o.msg.t === 'state')).toBe(true)
  })

  it('box opens only after both pull ≥0.8 for 500ms', () => {
    const { room, clock } = setup()
    both(room)
    for (const t of [0, 200, 400, 499]) {
      clock.t = t
      room.handle('G', { t: 'pull', amount: 0.9 })
      room.handle('R', { t: 'pull', amount: 0.9 })
    }
    expect(room.state().phase).toBe('together')
    clock.t = 500
    const out = [
      ...room.handle('G', { t: 'pull', amount: 0.9 }),
      ...room.handle('R', { t: 'pull', amount: 0.9 }),
    ]
    expect(room.state().phase).toBe('open')
    expect(out.some((o) => o.msg.t === 'state')).toBe(true)
  })

  it('relays the tail position with a pull', () => {
    const { room } = setup()
    both(room)
    const out = room.handle('G', { t: 'pull', amount: 0.6, p: [-1.2, 0.3, 0.65] })
    expect(out).toContainEqual({ to: 'others', msg: { t: 'pull', role: 'giver', amount: 0.6, p: [-1.2, 0.3, 0.65] } })
    // A hand may hold its end without pulling: the position still goes out.
    expect(room.handle('R', { t: 'pull', amount: 0, p: [0.1, 1.2, 0.4] })).toContainEqual({
      to: 'others', msg: { t: 'pull', role: 'recipient', amount: 0, p: [0.1, 1.2, 0.4] },
    })
    // Without one (an older client, or a release) the message is as it always was.
    expect(room.handle('G', { t: 'pull', amount: 0 })).toContainEqual({ to: 'others', msg: { t: 'pull', role: 'giver', amount: 0 } })
    // It is a picture for the other screen, not the room's state: nothing of it is kept.
    expect(JSON.stringify(room.state())).not.toContain('"p"')
    expect(JSON.stringify(room.snapshot())).not.toContain('"p"')
    expect(room.state().ribbon).toEqual({ giver: 0, recipient: 0 })
  })

  it('drops non-finite or out-of-range positions', () => {
    const { room } = setup()
    both(room)
    const relayed = (p: unknown) => {
      const out = room.handle('G', { t: 'pull', amount: 0.5, p } as never)
      const msg = out.find((o) => o.msg.t === 'pull')!.msg as { amount: number; p?: number[] }
      expect(msg.amount).toBe(0.5)
      return msg.p
    }
    // Not three finite numbers: the pull counts, the position is left out.
    for (const bad of [[NaN, 0, 0], [0, Infinity, 0], [1, 2], [1, 2, 3, 4], ['1', 0, 0], 'abc', null, { 0: 1, 1: 1, 2: 1, length: 3 }]) {
      expect(relayed(bad)).toBeUndefined()
    }
    // Outside the space round the box: brought back to its edge.
    expect(relayed([9, -3, -1e9])).toEqual([2, 0, -2])
    expect(relayed([-2.5, 2.5, 1.5])).toEqual([-2, 2, 1.5])
    // And only where a pull is taken at all.
    const open = toOpen({})
    expect(open.room.handle('G', { t: 'pull', amount: 0.5, p: [0, 1, 0] })).toEqual([])
  })

  it('stale pull does not count', () => {
    const { room, clock } = setup()
    both(room)
    room.handle('G', { t: 'pull', amount: 1 })
    clock.t = 400
    room.handle('R', { t: 'pull', amount: 1 })
    for (let t = 500; t <= 900; t += 100) {
      clock.t = t
      room.tick()
    }
    expect(room.state().phase).toBe('together')
    expect(room.state().ribbon.giver).toBe(0)
  })

  it('only recipient can peel; duplicates and out-of-range ids ignored', () => {
    const { room } = toOpen({})
    expect(room.handle('G', { t: 'peel', tiles: [1] })).toEqual([])
    expect(room.state().peeled).toEqual([])
    const out = room.handle('R', { t: 'peel', tiles: [0, 0, 5, 320, -1, 1.5] })
    expect(room.state().peeled).toEqual([0, 5])
    expect(out).toEqual([{ to: 'others', msg: { t: 'peel', tiles: [0, 5] } }])
    expect(room.handle('R', { t: 'peel', tiles: [5] })).toEqual([])
    expect(room.dirty).toBe(true)
  })

  it('box reveals at 85% peeled and fires onOpened once', () => {
    const { room } = toOpen({})
    const spy = vi.fn()
    room.onOpened = spy
    const need = Math.ceil(TILE_COUNT * 0.85)
    room.handle('R', { t: 'peel', tiles: Array.from({ length: need - 1 }, (_, i) => i) })
    expect(room.state().phase).toBe('open')
    const out = room.handle('R', { t: 'peel', tiles: [need - 1] })
    expect(need).toBe(272)
    expect(room.state().phase).toBe('reveal')
    expect(out.some((o) => o.msg.t === 'state')).toBe(true)
    room.handle('R', { t: 'peel', tiles: [300] })
    room.tick()
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('pinata intro lasts 3000ms', () => {
    const { room, clock } = setup({ mode: 'pinata' })
    both(room)
    clock.t = 2999
    expect(room.tick()).toEqual([])
    expect(room.state().phase).toBe('together')
    clock.t = 3000
    const out = room.tick()
    expect(room.state().phase).toBe('open')
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ to: 'all', msg: { t: 'state' } })
  })

  it('pinata bursts at 30 damage with seed hashString(id)', () => {
    const { room, clock } = toOpen({ mode: 'pinata' })
    const spy = vi.fn()
    room.onOpened = spy
    for (let i = 0; i < 9; i++) {
      clock.t += 400
      const out = room.handle('R', { t: 'swing', hit: true, power: 1 })
      expect(types(out)).toEqual(['hit'])
      expect(out[0].msg).toMatchObject({ t: 'hit', damage: 3, total: (i + 1) * 3 })
    }
    expect(room.state().pinata.damage).toBe(27)
    expect(room.state().phase).toBe('open')
    clock.t += 400
    const out = room.handle('R', { t: 'swing', hit: true, power: 1 })
    expect(types(out)).toEqual(['hit', 'burst', 'state'])
    expect(out[1].msg).toEqual({ t: 'burst', seed: hashString('g1') })
    expect(room.state().phase).toBe('reveal')
    expect(room.state().pinata.damage).toBe(30)
    expect(room.state().pinata.hits).toBe(10)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('swing cooldown ignores spam', () => {
    const { room, clock } = toOpen({ mode: 'pinata' })
    clock.t += 1000
    const a = room.handle('R', { t: 'swing', hit: true, power: 0.5 })
    clock.t += 100
    const b = room.handle('R', { t: 'swing', hit: true, power: 0.5 })
    expect(types(a)).toEqual(['hit'])
    expect(b).toEqual([])
    clock.t += 300
    expect(types(room.handle('R', { t: 'swing', hit: false, power: 0.5 }))).toEqual(['miss'])
    expect(room.handle('G', { t: 'swing', hit: true, power: 1 })).toEqual([])
    const r = room.handle('G', { t: 'rope', x: 5, y: -5 })
    expect(r).toEqual([{ to: 'others', msg: { t: 'rope', x: 1, y: -1 } }])
    expect(room.handle('R', { t: 'rope', x: 0, y: 0 })).toEqual([])
  })

  it('pause blocks actions while partner disconnected', () => {
    const { room } = toOpen({ mode: 'pinata' })
    const out = room.leave('R')
    expect(out.some((o) => o.msg.t === 'state')).toBe(true)
    expect(room.state().paused).toBe(true)
    expect(room.handle('G', { t: 'rope', x: 0.5, y: 0.5 })).toEqual([])
    const j = room.join('R', false)
    expect(j.role).toBe('recipient')
    expect(room.state().paused).toBe(false)
    expect(room.handle('G', { t: 'rope', x: 0.5, y: 0.5 })).toHaveLength(1)
  })

  it('newest connection takes its seat', () => {
    const { room } = setup()
    room.join('A', true)
    room.join('B', true)
    expect(room.roleOf('B')).toBe('giver')
    expect(room.roleOf('A')).toBe('spectator')
    room.leave('A')
    expect(room.state().seats.giver).toBe(true)
  })

  it('a remembered key does not take the giver seat from a connected tab', () => {
    const { room } = setup()
    room.join('A', true)
    const j = room.join('B', true, { remembered: true })
    expect(j.role).toBe('spectator')
    expect(room.roleOf('A')).toBe('giver')
    expect(j.out).toEqual([{ to: 'self', msg: expect.objectContaining({ t: 'welcome', you: 'spectator', giverElsewhere: true }) }])
  })

  it('a remembered key takes the giver seat when its holder is gone', () => {
    const { room } = setup()
    room.join('A', true)
    room.leave('A')
    expect(room.join('B', true, { remembered: true }).role).toBe('giver')
  })

  it('the giver tab itself comes back with a remembered key and keeps its seat', () => {
    const { room } = setup()
    room.join('A', true)
    expect(room.join('A', true, { remembered: true }).role).toBe('giver')
  })

  it('third client is spectator and cannot act', () => {
    const { room } = toOpen({})
    room.join('X', false)
    room.join('Y', true)
    const before = room.state().peeled
    expect(room.roleOf('X')).toBe('spectator')
    expect(room.handle('X', { t: 'peel', tiles: [3] })).toEqual([])
    expect(room.state().peeled).toEqual(before)
    const out = room.handle('X', { t: 'react', emoji: '\u{1F389}' })
    expect(out).toEqual([{ to: 'others', msg: { t: 'react', role: 'spectator', emoji: '\u{1F389}' } }])
    expect(room.handle('X', { t: 'react', emoji: 'toolongemoji' })).toEqual([])
  })

  it('third device during opening is spectator', () => {
    const { room } = toOpen({})
    const j = room.join('X', false)
    expect(j.role).toBe('spectator')
    expect(room.roleOf('R')).toBe('recipient')
    expect(room.handle('X', { t: 'peel', tiles: [3] })).toEqual([])
    expect(room.state().peeled).toEqual([])
    expect(room.join('R', false).role).toBe('recipient')
  })

  it('recipient seat handed over in lobby', () => {
    const { room } = setup()
    room.join('A', false)
    expect(room.join('B', false).role).toBe('recipient')
    expect(room.roleOf('A')).toBe('spectator')
  })

  it('newcomer takes recipient seat when holder disconnected mid-opening', () => {
    const { room } = toOpen({})
    room.leave('R')
    expect(room.state().paused).toBe(true)
    expect(room.join('N', false).role).toBe('recipient')
    expect(room.state().paused).toBe(false)
  })

  it('restores from snapshot', () => {
    const { room } = setup({}, { phase: 'open', peeled: [1, 2], damage: 5, hits: 2, updatedAt: 0 })
    const s = room.state()
    expect(s.phase).toBe('open')
    expect(s.peeled).toEqual([1, 2])
    expect(s.pinata).toMatchObject({ damage: 5, hits: 2, hp: 30 })
    expect(room.snapshot()).toEqual({ phase: 'open', peeled: [1, 2], damage: 5, hits: 2, updatedAt: 0, clip: 'none' })
    expect(room.dirty).toBe(false)
  })

  it('opened gift joins in opened phase', () => {
    const { room } = setup({ status: 'opened', openedAt: '2026-12-05T01:00:00.000Z' })
    const j = room.join('R', false)
    expect(room.state().phase).toBe('opened')
    expect(j.out[0].msg).toMatchObject({ t: 'welcome', state: { phase: 'opened' } })
  })

  it('bot fills giver seat', () => {
    const { room } = setup()
    const out = room.setBot(true)
    expect(out.some((o) => o.msg.t === 'state')).toBe(true)
    expect(room.state().bot).toBe(true)
    room.join('R', false)
    expect(room.state().phase).toBe('together')
    expect(room.state().seats.giver).toBe(true)
    room.setBot(false)
    expect(room.state().seats.giver).toBe(false)
  })

  describe('the reaction clip, as far as the room is told', () => {
    /** A box gift opened by both, the room at the reveal. */
    function opened(over: Partial<GiftRecord> = {}) {
      const s = toOpen(over)
      s.room.handle('R', { t: 'peel', tiles: Array.from({ length: TILE_COUNT }, (_, i) => i) })
      expect(s.room.state().phase).toBe('reveal')
      s.room.dirty = false
      return s
    }
    const states = (out: Outgoing[]) => out.filter((o) => o.msg.t === 'state')

    it('starts as none; the recipient says sending, the upload itself says sent: each is broadcast to everyone', () => {
      const { room } = opened()
      expect(room.state().clip).toBe('none')
      const a = room.handle('R', { t: 'clip', state: 'sending' })
      expect(states(a)).toHaveLength(1)
      expect(a[0]).toMatchObject({ to: 'all', msg: { t: 'state', state: { clip: 'sending' } } })
      expect(room.dirty).toBe(true)
      const b = room.clipArrived()
      expect(b).toHaveLength(1)
      expect(b[0]).toMatchObject({ to: 'all', msg: { t: 'state', state: { clip: 'sent' } } })
      expect(room.state().clip).toBe('sent')
      expect(room.clipArrived()).toEqual([]) // said once
    })

    it('"sent" is not a client\'s to say, not even the recipient\'s', () => {
      const { room } = opened()
      expect(room.handle('R', { t: 'clip', state: 'sent' } as never)).toEqual([])
      room.handle('R', { t: 'clip', state: 'sending' })
      expect(room.handle('R', { t: 'clip', state: 'sent' } as never)).toEqual([])
      expect(room.state().clip).toBe('sending')
    })

    it('a clip that arrives after the recipient has gone (or with nothing said before) is still said', () => {
      const { room } = opened()
      room.handle('R', { t: 'clip', state: 'sending' })
      room.leave('R')
      expect(room.state().clip).toBe('none')
      expect(room.clipArrived()[0]).toMatchObject({ to: 'all', msg: { t: 'state', state: { clip: 'sent' } } })
      expect(room.dirty).toBe(true)
      const quiet = opened()
      expect(quiet.room.clipArrived()).toHaveLength(1)
      // Never in a demo.
      expect(setup({ demo: true }).room.clipArrived()).toEqual([])
    })

    it('takes it from the recipient seat only', () => {
      const { room } = opened()
      room.join('S', false) // a later guest only watches
      expect(room.roleOf('S')).toBe('spectator')
      expect(room.handle('G', { t: 'clip', state: 'sending' })).toEqual([])
      expect(room.handle('S', { t: 'clip', state: 'none' })).toEqual([])
      expect(room.handle('nobody', { t: 'clip', state: 'sending' })).toEqual([])
      expect(room.state().clip).toBe('none')
      expect(room.dirty).toBe(false)
    })

    it('takes valid states only', () => {
      const { room } = opened()
      for (const state of ['recording', 'deleted', 'sent', '', null, 1, undefined, { a: 1 }]) {
        expect(room.handle('R', { t: 'clip', state } as never)).toEqual([])
      }
      expect(room.state().clip).toBe('none')
    })

    it('takes it only once the gift is open', () => {
      const lobby = setup()
      lobby.room.join('R', false)
      expect(lobby.room.handle('R', { t: 'clip', state: 'sending' })).toEqual([])
      const open = toOpen({})
      expect(open.room.handle('R', { t: 'clip', state: 'sending' })).toEqual([])
      expect(open.room.state().clip).toBe('none')
      // A revisit of an opened gift: the recipient may still send it.
      const later = setup({ status: 'opened', openedAt: '2026-12-05T01:00:00.000Z' })
      lobby.room.leave('R')
      later.room.join('R', false)
      expect(states(later.room.handle('R', { t: 'clip', state: 'sending' }))).toHaveLength(1)
    })

    it('a failed send goes back to none; once sent, it stays sent', () => {
      const { room } = opened()
      room.handle('R', { t: 'clip', state: 'sending' })
      expect(room.handle('R', { t: 'clip', state: 'none' })[0]).toMatchObject({ msg: { state: { clip: 'none' } } })
      room.handle('R', { t: 'clip', state: 'sending' })
      room.clipArrived()
      expect(room.handle('R', { t: 'clip', state: 'none' })).toEqual([])
      expect(room.handle('R', { t: 'clip', state: 'sending' })).toEqual([])
      expect(room.state().clip).toBe('sent')
    })

    it('says nothing twice', () => {
      const { room } = opened()
      expect(room.handle('R', { t: 'clip', state: 'none' })).toEqual([])
      room.handle('R', { t: 'clip', state: 'sending' })
      expect(room.handle('R', { t: 'clip', state: 'sending' })).toEqual([])
    })

    it('a recipient who leaves in mid-send does not leave the giver waiting', () => {
      const { room } = opened()
      room.handle('R', { t: 'clip', state: 'sending' })
      const out = room.leave('R')
      expect(out[0]).toMatchObject({ to: 'all', msg: { t: 'state', state: { clip: 'none' } } })
      // …but the giver leaving changes nothing, and a clip that arrived stays.
      room.join('R', false)
      room.handle('R', { t: 'clip', state: 'sending' })
      room.leave('G')
      expect(room.state().clip).toBe('sending')
      room.clipArrived()
      room.leave('R')
      expect(room.state().clip).toBe('sent')
    })

    it('is never said in a demo: nothing is uploaded there', () => {
      const { room } = setup({ demo: true })
      room.setBot(true)
      room.join('R', false)
      for (const t of [0, 250, 500]) {
        room.handle('bot', { t: 'pull', amount: 1 })
        room.handle('R', { t: 'pull', amount: 1 })
      }
      room.handle('R', { t: 'peel', tiles: Array.from({ length: TILE_COUNT }, (_, i) => i) })
      expect(room.handle('R', { t: 'clip', state: 'sending' })).toEqual([])
      expect(room.state().clip).toBe('none')
    })

    it('is in the snapshot, and a room restored from it still knows the clip arrived', () => {
      const { room } = opened()
      room.handle('R', { t: 'clip', state: 'sending' })
      room.clipArrived()
      const snap = room.snapshot()
      expect(snap.clip).toBe('sent')
      const again = setup({}, snap).room
      expect(again.state().clip).toBe('sent')
      // A giver who arrives later is welcomed with it.
      expect(again.join('G', true).out[0]).toMatchObject({ to: 'self', msg: { t: 'welcome', state: { clip: 'sent' } } })
    })

    it('a snapshot taken in mid-send restores as none (nobody is sending any more), an old one without it too', () => {
      const { room } = opened()
      room.handle('R', { t: 'clip', state: 'sending' })
      expect(room.snapshot().clip).toBe('sending')
      expect(setup({}, room.snapshot()).room.state().clip).toBe('none')
      expect(setup({}, { phase: 'opened', peeled: [], damage: 0, hits: 0, updatedAt: 0 }).room.state().clip).toBe('none')
    })
  })
})
