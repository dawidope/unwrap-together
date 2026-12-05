import { describe, expect, it } from 'vitest'
import { wrapLines } from './polaroidArt'

const measure = (s: string) => s.length * 10

describe('wrapLines', () => {
  it('breaks at spaces and keeps every word', () => {
    const lines = wrapLines('the red one from the shop window', 100, measure)
    expect(lines).toEqual(['the red', 'one from', 'the shop', 'window'])
    for (const l of lines) expect(measure(l)).toBeLessThanOrEqual(100)
  })
  it('cuts a word that is longer than the line', () => {
    expect(wrapLines('abcdefghijklmnopqrstuvwxy z', 100, measure)).toEqual(['abcdefghij', 'klmnopqrst', 'uvwxy z'])
  })
  it('keeps line breaks and survives nothing', () => {
    expect(wrapLines('a\nb', 100, measure)).toEqual(['a', 'b'])
    expect(wrapLines('', 100, measure)).toEqual([])
  })
})
