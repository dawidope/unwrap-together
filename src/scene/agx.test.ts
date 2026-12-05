import { describe, expect, it } from 'vitest'
import { develop, hexToRgb, undevelop } from './agx'

const SATURATION = 1.2
const to8 = (c: number[]) => c.map((v) => Math.round(v * 255))

describe('develop (AgX, then saturation)', () => {
  it('puts middle grey near the middle of the display range', () => {
    const [r, g, b] = to8(develop([0.18, 0.18, 0.18], 1))
    expect(r).toBe(g)
    expect(g).toBe(b)
    expect(r).toBeGreaterThan(120)
    expect(r).toBeLessThan(136)
  })

  it('leaves grey alone when saturation changes', () => {
    expect(to8(develop([0.5, 0.5, 0.5], 1.4))).toEqual(to8(develop([0.5, 0.5, 0.5], 1)))
  })
})

describe('undevelop', () => {
  // Every backdrop colour of the set, lit and dimmed.
  const palette = [
    '#F6F2EA', '#EAE4D8', '#DDD6C8', '#93897A', '#62594D', '#1B1916',
    '#63503F', '#3F3329', '#1A1714', '#45382D', '#2A221D', '#141210',
  ]

  it.each(palette)('finds the scene colour that develops into %s', (hex) => {
    const display = hexToRgb(hex)
    const scene = undevelop(display, SATURATION)
    expect(scene.every((v) => v > 0 && Number.isFinite(v))).toBe(true)
    const back = develop(scene, SATURATION)
    for (let i = 0; i < 3; i++) expect(Math.abs(back[i] - display[i])).toBeLessThan(1e-4)
    expect(to8(back)).toEqual(to8(display))
  })
})
