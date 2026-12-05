import { expect, it } from 'vitest'
import { roomEvents, type RoomEvent } from './events'

it('emits to subscribers and unsubscribes', () => {
  const got: RoomEvent[] = []
  const off = roomEvents.on((e) => got.push(e))
  roomEvents.emit({ t: 'miss' })
  off()
  roomEvents.emit({ t: 'miss' })
  expect(got).toEqual([{ t: 'miss' }])
})
