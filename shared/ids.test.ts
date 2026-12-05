import { expect, it } from 'vitest'
import { newGiftId, newGiverKey, sha256Hex } from './ids.ts'

it('ids have the right shape', () => {
  expect(newGiftId()).toMatch(/^[0-9A-Za-z]{10}$/)
  expect(newGiverKey()).toMatch(/^[0-9A-Za-z]{24}$/)
})
it('sha256Hex matches known vector', async () => {
  expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})
