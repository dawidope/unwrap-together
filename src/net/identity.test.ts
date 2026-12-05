import { describe, it, expect } from 'vitest'
import { clientId, rememberGiverKey, giverKeyFor } from './identity'

function memStore(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size },
  } as Storage
}

describe('identity', () => {
  it('clientId is per tab', () => {
    const a = memStore(), b = memStore()
    const ia = clientId(a)
    expect(clientId(a)).toBe(ia)
    expect(clientId(b)).not.toBe(ia)
    expect(a.getItem('ut.clientId')).toBe(ia)
  })

  it('giverKeyFor prefers url key then stored', () => {
    const s = memStore()
    expect(giverKeyFor('g1', null, s)).toBeUndefined()
    rememberGiverKey('g1', 'stored', s)
    expect(s.getItem('ut.giverKey.g1')).toBe('stored')
    expect(giverKeyFor('g1', null, s)).toBe('stored')
    expect(giverKeyFor('g1', 'fromUrl', s)).toBe('fromUrl')
    expect(giverKeyFor('g2', null, s)).toBeUndefined()
  })
})
