import { expect, it } from 'vitest'
import { hashString, mulberry32 } from './rng.ts'

it('mulberry32 is deterministic', () => {
  const a = mulberry32(42), b = mulberry32(42)
  expect([a(), a(), a()]).toEqual([b(), b(), b()])
})
it('hashString is stable and unsigned', () => {
  expect(hashString('k7Qm2xPdAb')).toBe(hashString('k7Qm2xPdAb'))
  expect(hashString('x')).toBeGreaterThanOrEqual(0)
})
