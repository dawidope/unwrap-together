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
    expect(elf.step(st('together', 0.5))).toEqual([{ t: 'pull', amount: 0.95 }])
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
    expect(elf.step(st('together', 0.9))).toEqual([{ t: 'pull', amount: 0.95 }])
    // once engaged it keeps pulling (values go stale after 300ms) until the recipient is at 0
    t += 100
    expect(elf.step(st('together', 0.1))).toEqual([{ t: 'pull', amount: 0.95 }])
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
