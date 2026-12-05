import { expect, it } from 'vitest'
import { TILE_COUNT, damageFor } from './rules.ts'

it('damageFor', () => {
  expect(damageFor(false, 1)).toBe(0)
  expect(damageFor(true, 0)).toBe(1)
  expect(damageFor(true, 0.5)).toBe(2)
  expect(damageFor(true, 1)).toBe(3)
  expect(damageFor(true, 7)).toBe(3)
})
it('TILE_COUNT is 320', () => expect(TILE_COUNT).toBe(320))
