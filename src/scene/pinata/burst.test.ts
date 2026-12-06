import { describe, expect, it } from 'vitest'
import { BURST_COUNTS, burstCounts, burstParticles, hitScraps, scrapCounts } from './burst'
import { createBurstSim, idleBurstSim, loadBurstSim, spawnBurstSim, stepBurstSim, FIXED_STEP } from './burstSim'

const counts = { shard: 90, candy: 60, confetti: 400, tissue: 60, glitter: 180 }
const TOTAL = 790

describe('burstParticles', () => {
  it('same seed same particles', () => {
    expect(burstParticles(7, counts)).toEqual(burstParticles(7, counts))
    expect(burstParticles(7, counts)).not.toEqual(burstParticles(8, counts))
  })

  it('counts respected', () => {
    const order = ['shard', 'candy', 'confetti', 'tissue', 'glitter']
    const ps = burstParticles(7, { shard: 5, candy: 3, confetti: 11, tissue: 2, glitter: 4 })
    const n = (k: string) => ps.filter((p) => p.kind === k).length
    expect(ps).toHaveLength(25)
    expect([n('shard'), n('candy'), n('confetti'), n('tissue'), n('glitter')]).toEqual([5, 3, 11, 2, 4])
    expect(ps.map((p) => p.kind)).toEqual([...ps.map((p) => p.kind)].sort((a, b) => order.indexOf(a) - order.indexOf(b)))
    expect(burstParticles(7, { shard: 0, candy: 0, confetti: 0, tissue: 0, glitter: 0 })).toEqual([])
  })

  it('velocities point outward', () => {
    for (const seed of [1, 7, 12345, 0xffffffff]) {
      for (const p of burstParticles(seed, counts)) {
        if (p.kind !== 'shard') continue
        const dot = p.pos[0] * p.vel[0] + p.pos[1] * p.vel[1] + p.pos[2] * p.vel[2]
        expect(dot).toBeGreaterThan(0)
      }
    }
  })

  it('a kind keeps its particles when the other counts change', () => {
    const a = burstParticles(7, counts).filter((p) => p.kind === 'candy')
    const b = burstParticles(7, { ...counts, shard: 45, confetti: 200 }).filter((p) => p.kind === 'candy')
    expect(b).toEqual(a)
  })

  it('some shards carry the gold of the cone tips', () => {
    const shards = burstParticles(7, counts).filter((p) => p.kind === 'shard')
    const gold = shards.filter((p) => p.color === '#E8BC62').length
    expect(gold).toBeGreaterThan(5)
    expect(gold).toBeLessThan(shards.length / 2)
  })

  it('scales the counts by the tier', () => {
    expect(burstCounts(1)).toEqual(BURST_COUNTS)
    expect(burstCounts(0.5)).toEqual({ shard: 45, candy: 30, confetti: 200, tissue: 30, glitter: 90 })
  })
})

describe('burst simulation', () => {
  const run = (seed: number, seconds: number) => {
    const sim = createBurstSim(TOTAL)
    loadBurstSim(sim, burstParticles(seed, counts), [0, 1.42, 0])
    for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) stepBurstSim(sim)
    return sim
  }

  it('starts from the seed alone: every piece at its own offset from the origin, unturned', () => {
    const particles = burstParticles(7, counts)
    const a = createBurstSim(TOTAL)
    const b = createBurstSim(TOTAL)
    loadBurstSim(a, particles, [0, 1.42, 0])
    loadBurstSim(b, burstParticles(7, counts), [0, 1.42, 0])
    expect(Array.from(a.pos)).toEqual(Array.from(b.pos))
    expect(Array.from(a.vel)).toEqual(Array.from(b.vel))
    expect(Array.from(a.out)).toEqual(Array.from(b.out))
    particles.forEach((p, i) => {
      expect(a.pos[i * 3]).toBe(Math.fround(p.pos[0]))
      expect(a.pos[i * 3 + 1]).toBe(Math.fround(p.pos[1] + 1.42))
      expect(a.pos[i * 3 + 2]).toBe(Math.fround(p.pos[2]))
      expect(a.vel[i * 3]).toBe(Math.fround(p.vel[0]))
      expect(a.vel[i * 3 + 1]).toBe(Math.fround(p.vel[1]))
      expect(a.vel[i * 3 + 2]).toBe(Math.fround(p.vel[2]))
    })
    // There is no pose to pass: the star's swing cannot reach the simulation.
    expect(loadBurstSim.length).toBe(3)
  })

  it('rests on the floor it is given', () => {
    const sim = createBurstSim(TOTAL, 0.5)
    loadBurstSim(sim, burstParticles(7, counts), [0, 1.92, 0])
    for (let i = 0; i < 14 * 120; i++) stepBurstSim(sim)
    expect(sim.awake).toBe(0)
    let lowest = Infinity
    for (let i = 0; i < sim.count; i++) lowest = Math.min(lowest, sim.pos[i * 3 + 1])
    expect(lowest).toBeGreaterThanOrEqual(0.5)
    expect(lowest).toBeLessThan(0.52)
  })

  it('is the same on every device: same seed, same state after the same steps', () => {
    expect(Array.from(run(7, 1.5).pos)).toEqual(Array.from(run(7, 1.5).pos))
  })

  it('nothing falls through the floor', () => {
    const sim = run(7, 3)
    for (let i = 0; i < sim.count; i++) expect(sim.pos[i * 3 + 1]).toBeGreaterThanOrEqual(0)
  })

  it('everything comes to rest', () => {
    const sim = run(7, 14)
    expect(sim.awake).toBe(0)
    const before = Array.from(sim.pos)
    stepBurstSim(sim)
    expect(Array.from(sim.pos)).toEqual(before)
  })
})

describe('hitScraps', () => {
  const at = [0.2, 0.1, 0.97] as const

  it('same seed same scraps, on every screen', () => {
    expect(hitScraps(99, 2, at, 1)).toEqual(hitScraps(99, 2, at, 1))
    expect(hitScraps(99, 2, at, 1)).not.toEqual(hitScraps(100, 2, at, 1))
  })

  it('a harder blow knocks more off, and only a hard one tears tissue', () => {
    for (const damage of [1, 2, 3]) {
      const scraps = hitScraps(5, damage, at, -1)
      const want = scrapCounts(damage)
      const n = (k: string) => scraps.filter((p) => p.kind === k).length
      expect([n('shard'), n('confetti'), n('tissue')]).toEqual([want.shard, want.confetti, want.tissue])
    }
    expect(scrapCounts(1).tissue).toBe(0)
    expect(hitScraps(5, 3, at, 1).length).toBeGreaterThan(hitScraps(5, 1, at, 1).length)
  })

  it('leaves from where the stick landed, away from the ball', () => {
    for (const p of hitScraps(5, 3, at, 1)) {
      expect(Math.hypot(p.pos[0], p.pos[1], p.pos[2])).toBeLessThan(0.45)
      expect(p.pos[2]).toBeGreaterThan(0.2)
      expect(p.vel[2]).toBeGreaterThan(0)
    }
  })
})

describe('a simulation fed piece by piece', () => {
  it('holds nothing until a piece is spawned, then lets it fall and rest', () => {
    const sim = createBurstSim(8, 0)
    idleBurstSim(sim)
    expect(sim.awake).toBe(0)
    const scraps = hitScraps(5, 3, [0, 0, 1], 1)
    spawnBurstSim(sim, 3, scraps[0], [0, 1.42, 0])
    spawnBurstSim(sim, 3, scraps[1], [0, 1.42, 0])
    spawnBurstSim(sim, 5, scraps[2], [0, 1.42, 0])
    expect(sim.awake).toBe(2)
    expect(sim.out[3 * 5 + 1]).toBeCloseTo(1.42 + scraps[1].pos[1], 5)
    for (let i = 0; i < 12 * 120; i++) stepBurstSim(sim)
    expect(sim.awake).toBe(0)
    expect(sim.pos[3 * 3 + 1]).toBeLessThan(0.05)
    // The slots nobody used never moved.
    expect(sim.pos[0]).toBe(0)
    expect(sim.pos[1]).toBe(0)
  })
})
