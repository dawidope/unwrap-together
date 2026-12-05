import { afterEach, describe, expect, it, vi } from 'vitest'
import { getQualityTier, tierSettings } from './quality'

function device(o: { w: number; h: number; touch: number; cores: number; search?: string }) {
  vi.stubGlobal('navigator', { maxTouchPoints: o.touch, hardwareConcurrency: o.cores })
  vi.stubGlobal('screen', { width: o.w, height: o.h })
  vi.stubGlobal('location', { search: o.search ?? '' })
}

afterEach(() => vi.unstubAllGlobals())

describe('getQualityTier', () => {
  it('puts a touch phone (412x915) on the low tier', () => {
    device({ w: 412, h: 915, touch: 5, cores: 8 })
    expect(getQualityTier()).toBe('low')
  })

  it('puts a desktop (1920x1080, 8 cores) on the high tier', () => {
    device({ w: 1920, h: 1080, touch: 0, cores: 8 })
    expect(getQualityTier()).toBe('high')
  })

  it('lets ?q=high override a phone', () => {
    device({ w: 412, h: 915, touch: 5, cores: 8, search: '?q=high' })
    expect(getQualityTier()).toBe('high')
  })

  it('lets ?q=low override a desktop', () => {
    device({ w: 1920, h: 1080, touch: 0, cores: 8, search: '?q=low' })
    expect(getQualityTier()).toBe('low')
  })

  it('puts a machine with 4 cores or fewer on the low tier', () => {
    device({ w: 1920, h: 1080, touch: 0, cores: 4 })
    expect(getQualityTier()).toBe('low')
  })

  it('keeps a large touch screen (tablet, 8 cores) on the high tier', () => {
    device({ w: 1024, h: 1366, touch: 5, cores: 8 })
    expect(getQualityTier()).toBe('high')
  })

  it('ignores an unknown ?q= value', () => {
    device({ w: 1920, h: 1080, touch: 0, cores: 8, search: '?q=ultra' })
    expect(getQualityTier()).toBe('high')
  })
})

describe('tierSettings', () => {
  it('matches the agreed budgets', () => {
    expect(tierSettings.high).toEqual({ dpr: [1, 2], dof: true, particleScale: 1, shadowMap: 2048 })
    expect(tierSettings.low).toEqual({ dpr: [1, 1.5], dof: false, particleScale: 0.5, shadowMap: 1024 })
  })
})
