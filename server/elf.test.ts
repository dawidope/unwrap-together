import { describe, expect, it } from 'vitest'
import { ElfBot } from './elf.ts'
import type { Phase, RoomState } from '../shared/protocol.ts'

const st = (phase: Phase, recipient = 0): RoomState => ({
  giftId: 'g', mode: 'box', phase, paused: false, seats: { giver: true, recipient: true },
  ribbon: { giver: 0, recipient }, peeled: [], pinata: { damage: 0, hits: 0, hp: 12, burstSeed: 1 }, bot: true,
})

describe('ElfBot', () => {
  it('box elf pulls 0.95 after recipient holds ≥0.4 for 350ms', () => {
    let t = 1000
    const elf = new ElfBot('box', () => t)
    expect(elf.step(st('together', 0.5))).toEqual([])
    t += 349
    expect(elf.step(st('together', 0.5))).toEqual([])
    t += 1
    expect(elf.step(st('together', 0.5))).toMatchObject([{ t: 'pull', amount: 0.95 }])
  })

  it('box elf draws its end of the ribbon out along a smooth path, and holds it there', () => {
    let t = 5000
    const elf = new ElfBot('box', () => t)
    elf.step(st('together', 0.9))
    const path: [number, number, number][] = []
    for (let i = 0; i < 40; i++) {
      t += i === 0 ? 350 : 100
      const [m] = elf.step(st('together', 0.9))
      if (m.t !== 'pull' || !m.p) throw new Error('the elf sends where its hand is')
      expect(m.amount).toBe(0.95)
      path.push(m.p)
    }
    const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    // It starts where the giver's tail hangs (the left one, over the box's -x face) and ends well out in front of it.
    expect(dist(path[0], [-0.69, 0.62, 0.28])).toBeLessThan(0.08)
    expect(dist(path[39], path[0])).toBeGreaterThan(0.5)
    expect(path[39][0]).toBeLessThan(-1)
    // No jumps on the way (ten steps a second), and it never quite stands still: a hand, not a peg.
    for (let i = 1; i < path.length; i++) {
      expect(dist(path[i], path[i - 1])).toBeLessThan(0.16)
      expect(dist(path[i], path[i - 1])).toBeGreaterThan(0.0005)
      for (const v of path[i]) expect(Number.isFinite(v)).toBe(true)
    }
    for (let i = 20; i < path.length; i++) expect(dist(path[i], path[39])).toBeLessThan(0.08)
    // Letting go carries no position; a new pull starts from the tail again.
    t += 100
    expect(elf.step(st('together', 0))).toEqual([{ t: 'pull', amount: 0 }])
    t += 100
    elf.step(st('together', 0.9))
    t += 350
    const [again] = elf.step(st('together', 0.9))
    expect(again.t === 'pull' && again.p && dist(again.p, path[0])).toBeLessThan(0.08)
  })

  it('box elf restarts the hold timer when the recipient dips below 0.4 before engaging', () => {
    let t = 0
    const elf = new ElfBot('box', () => t)
    elf.step(st('together', 0.5))
    t += 300
    elf.step(st('together', 0.2))
    t += 100
    expect(elf.step(st('together', 0.5))).toEqual([])
  })

  it('box elf releases when recipient lets go', () => {
    let t = 0
    const elf = new ElfBot('box', () => t)
    elf.step(st('together', 0.9))
    t += 400
    expect(elf.step(st('together', 0.9))).toMatchObject([{ t: 'pull', amount: 0.95 }])
    // once engaged it keeps pulling (values go stale after 300ms) until the recipient is at 0
    t += 100
    expect(elf.step(st('together', 0.1))).toMatchObject([{ t: 'pull', amount: 0.95 }])
    t += 100
    expect(elf.step(st('together', 0))).toEqual([{ t: 'pull', amount: 0 }])
    t += 100
    expect(elf.step(st('together', 0))).toEqual([])
  })

  it('pinata elf rope follows the formula', () => {
    let t = 0
    const elf = new ElfBot('pinata', () => t)
    expect(elf.step({ ...st('together'), mode: 'pinata' })).toEqual([])
    for (const at of [800, 1234]) {
      t = at
      const [m] = elf.step({ ...st('open'), mode: 'pinata' })
      expect(m).toEqual({
        t: 'rope',
        x: 0.35 * Math.sin((2 * Math.PI * at) / 3200),
        y: 0.15 * Math.sin((2 * Math.PI * at) / 2100),
      })
    }
  })
})
