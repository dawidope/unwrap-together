import { expect, test } from 'vitest'
import { prepareImage } from './image'

test('prepareImage rejects non-image', async () => {
  const file = new File(['not a picture'], 'notes.txt', { type: 'text/plain' })
  await expect(prepareImage(file)).rejects.toThrow('Please choose a photo')
})
