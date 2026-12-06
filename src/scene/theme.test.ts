import { describe, expect, it } from 'vitest'
import { reservedFor, sceneTheme } from './theme'

describe('reservedFor', () => {
  it('keeps the full bands on a tall phone', () => {
    expect(reservedFor(915)).toEqual(sceneTheme.reserved)
  })

  it('gives way on a short phone, so the subject keeps more than a third of the height', () => {
    const { top, bottom } = reservedFor(640)
    expect(top).toBe(141)
    expect(bottom).toBe(256)
    expect((640 - top - bottom) / 640).toBeGreaterThan(0.35)
  })
})
