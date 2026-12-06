import { describe, expect, it } from 'vitest'
import { MAX_REACTION_FRAMES, MAX_REACTION_FRAME_CHARS, REACTION_QUALITIES, REACTION_WIDTH, ReactionBuffer, encodeFrame } from './reaction'
import { CLIP_FPS, CLIP_FRAME_MS, CLIP_SECONDS } from '../lib/clipTiming'

describe('ReactionBuffer', () => {
  it('ReactionBuffer keeps only the last 30 frames in order', () => {
    const b = new ReactionBuffer()
    for (let i = 0; i < 40; i++) b.push(`f${i}`)
    const want = Array.from({ length: 30 }, (_, i) => `f${i + 10}`)
    expect(b.frames()).toEqual(want)
  })

  it('returns what it has, in order, before it is full', () => {
    const b = new ReactionBuffer()
    b.push('a'); b.push('b'); b.push('c')
    expect(b.frames()).toEqual(['a', 'b', 'c'])
  })

  it('sizes itself from fps × seconds and never above 30', () => {
    const small = new ReactionBuffer(2, 2)
    for (let i = 0; i < 9; i++) small.push(`f${i}`)
    expect(small.frames()).toEqual(['f5', 'f6', 'f7', 'f8'])
    const big = new ReactionBuffer(30, 10)
    for (let i = 0; i < 100; i++) big.push(`f${i}`)
    expect(big.frames()).toHaveLength(30)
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

describe('encodeFrame', () => {
  const canvas = (len: (q: number) => number) => ({ toDataURL: (_t: string, q: number) => 'x'.repeat(len(q)) })
  it('keeps the best quality (0.8) when the frame fits', () => {
    const asked: number[] = []
    expect(encodeFrame({ toDataURL: (_t, q) => (asked.push(q), 'x'.repeat(100)) })).toHaveLength(100)
    expect(asked).toEqual([0.8])
  })
  it('lowers quality until the data URL fits the API limit', () => {
    const out = encodeFrame(canvas((q) => (q > 0.6 ? MAX_REACTION_FRAME_CHARS + 1 : 500)))
    expect(out).toHaveLength(500)
  })
  it('gives up on a frame that never fits', () => {
    expect(encodeFrame(canvas(() => MAX_REACTION_FRAME_CHARS + 1))).toBeNull()
  })
})

describe('the clip the recipient records', () => {
  it('is 10 frames a second for 3 seconds: 30 frames, played back at the same speed', () => {
    expect(CLIP_FPS).toBe(10)
    expect(CLIP_SECONDS).toBe(3)
    expect(CLIP_FRAME_MS).toBe(100)
    expect(MAX_REACTION_FRAMES).toBe(CLIP_FPS * CLIP_SECONDS)
    const b = new ReactionBuffer()
    for (let i = 0; i < 100; i++) b.push(`f${i}`)
    expect(b.frames()).toHaveLength(30)
  })
  it('is 480 px wide unless the tier says otherwise, JPEG from 0.8 down, a frame at most 120,000 characters', () => {
    expect(REACTION_WIDTH).toBe(480)
    expect(REACTION_QUALITIES[0]).toBe(0.8)
    expect([...REACTION_QUALITIES]).toEqual([...REACTION_QUALITIES].sort((a, b) => b - a))
    expect(MAX_REACTION_FRAME_CHARS).toBe(120_000)
  })
})
