import { describe, it, expect, vi, afterEach } from 'vitest'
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
  afterEach(() => vi.unstubAllGlobals())

  it('clientId works without crypto.randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) })
    expect((crypto as Crypto).randomUUID).toBeUndefined()
    const s = memStore()
    const id = clientId(s)
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(clientId(s)).toBe(id)
  })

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
