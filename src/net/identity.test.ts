import { describe, it, expect, vi, afterEach } from 'vitest'
import { clientId, rememberGiverKey, giverKeyFor, resolveSeat } from './identity'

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

describe('resolveSeat', () => {
  it('takes the key from the link first, then the remembered one', () => {
    expect(resolveSeat({ urlKey: 'url', remembered: 'kept', asRecipient: false })).toEqual({ giverKey: 'url', clientIdVariant: 'main' })
    expect(resolveSeat({ urlKey: null, remembered: 'kept', asRecipient: false })).toEqual({ giverKey: 'kept', clientIdVariant: 'main' })
    expect(resolveSeat({ urlKey: null, remembered: null, asRecipient: false })).toEqual({ giverKey: undefined, clientIdVariant: 'main' })
  })

  it('as=recipient never yields a giver key and speaks with the second identity', () => {
    for (const urlKey of ['url', null]) {
      for (const remembered of ['kept', null]) {
        expect(resolveSeat({ urlKey, remembered, asRecipient: true })).toEqual({ giverKey: undefined, clientIdVariant: 'recipient' })
      }
    }
  })

  it('the two identities of one tab differ and are stable', () => {
    const s = memStore()
    const main = clientId(s)
    const other = clientId(s, 'recipient')
    expect(other).not.toBe(main)
    expect(clientId(s, 'recipient')).toBe(other)
    expect(clientId(s)).toBe(main)
  })
})
