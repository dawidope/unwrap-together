import { describe, expect, it, vi } from 'vitest'
import { isChunkError, isWebGLError, reloadOnce } from './recover'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe('isChunkError', () => {
  it('knows the stale-chunk messages of Chrome, Safari, Firefox and Vite', () => {
    expect(isChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/GiftPage-abc.js'))).toBe(true)
    expect(isChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isChunkError(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe(true)
    expect(isChunkError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
  })
  it('leaves other errors alone', () => {
    expect(isChunkError(new Error('Error creating WebGL context.'))).toBe(false)
    expect(isChunkError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false)
    expect(isChunkError(undefined)).toBe(false)
  })
})

describe('isWebGLError', () => {
  it('spots a context that could not be made', () => {
    expect(isWebGLError(new Error('Error creating WebGL context.'))).toBe(true)
    expect(isWebGLError(new Error('boom'))).toBe(false)
  })
})

describe('reloadOnce', () => {
  it('reloads once, then not again within a minute, then again later', () => {
    const s = mem()
    const reload = vi.fn()
    expect(reloadOnce(s, 1_000_000, reload)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(reloadOnce(s, 1_030_000, reload)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(reloadOnce(s, 1_070_000, reload)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })
  it('does not reload without storage, so it can never loop', () => {
    const reload = vi.fn()
    expect(reloadOnce(undefined, 0, reload)).toBe(false)
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => undefined }
    expect(reloadOnce(broken, 0, reload)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
})
