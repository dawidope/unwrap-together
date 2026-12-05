import { describe, expect, it } from 'vitest'
import { MAX_REACTION_FRAME_CHARS, ReactionBuffer, encodeFrame, sampleEvenly } from './reaction'

describe('ReactionBuffer', () => {
  it('ReactionBuffer keeps only the last 24 frames in order', () => {
    const b = new ReactionBuffer()
    for (let i = 0; i < 40; i++) b.push(`f${i}`)
    const want = Array.from({ length: 24 }, (_, i) => `f${i + 16}`)
    expect(b.frames()).toEqual(want)
  })

  it('returns what it has, in order, before it is full', () => {
    const b = new ReactionBuffer()
    b.push('a'); b.push('b'); b.push('c')
    expect(b.frames()).toEqual(['a', 'b', 'c'])
  })

  it('sizes itself from fps × seconds and never above 24', () => {
    const small = new ReactionBuffer(2, 2)
    for (let i = 0; i < 9; i++) small.push(`f${i}`)
    expect(small.frames()).toEqual(['f5', 'f6', 'f7', 'f8'])
    const big = new ReactionBuffer(30, 10)
    for (let i = 0; i < 100; i++) big.push(`f${i}`)
    expect(big.frames()).toHaveLength(24)
  })

  it('hands out a copy and forgets everything on clear', () => {
    const b = new ReactionBuffer()
    b.push('a')
    b.frames().push('x')
    expect(b.frames()).toEqual(['a'])
    b.clear()
    expect(b.frames()).toEqual([])
  })
})

describe('sampleEvenly', () => {
  it('picks six frames spread from first to last, with their positions', () => {
    const frames = Array.from({ length: 24 }, (_, i) => `f${i}`)
    expect(sampleEvenly(frames, 6).map((s) => s.index)).toEqual([0, 5, 9, 14, 18, 23])
    expect(sampleEvenly(frames, 6)[1].frame).toBe('f5')
  })
  it('returns every frame when there are too few to sample', () => {
    expect(sampleEvenly(['a', 'b'], 6)).toEqual([{ index: 0, frame: 'a' }, { index: 1, frame: 'b' }])
    expect(sampleEvenly([], 6)).toEqual([])
  })
})

describe('encodeFrame', () => {
  const canvas = (len: (q: number) => number) => ({ toDataURL: (_t: string, q: number) => 'x'.repeat(len(q)) })
  it('keeps quality 0.6 when the frame fits', () => {
    expect(encodeFrame(canvas(() => 100))).toHaveLength(100)
  })
  it('lowers quality until the data URL fits the API limit', () => {
    const out = encodeFrame(canvas((q) => (q > 0.4 ? MAX_REACTION_FRAME_CHARS + 1 : 500)))
    expect(out).toHaveLength(500)
  })
  it('gives up on a frame that never fits', () => {
    expect(encodeFrame(canvas(() => MAX_REACTION_FRAME_CHARS + 1))).toBeNull()
  })
})
