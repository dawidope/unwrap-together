import { describe, expect, it } from 'vitest'
import { effectiveRate, readMuted, writeMuted } from './sfx'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe('mute persistence', () => {
  it('round-trips through ut.muted', () => {
    const s = mem()
    expect(readMuted(s)).toBe(false)
    writeMuted(s, true)
    expect(s.getItem('ut.muted')).toBe('1')
    expect(readMuted(s)).toBe(true)
    writeMuted(s, false)
    expect(s.getItem('ut.muted')).toBe('0')
    expect(readMuted(s)).toBe(false)
  })
  it('tolerates missing storage', () => {
    expect(readMuted(undefined)).toBe(false)
    expect(() => writeMuted(undefined, true)).not.toThrow()
  })
})

describe('effectiveRate', () => {
  it('multiplies by time scale, clamped at 0.35', () => {
    expect(effectiveRate(undefined, () => 1)).toBe(1)
    expect(effectiveRate(2, () => 0.5)).toBe(1)
    expect(effectiveRate(1, () => 0.1)).toBe(0.35)
    expect(effectiveRate(1, () => NaN)).toBe(1)
  })
})
