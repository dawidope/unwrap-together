import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { photoFileName, reactionFileName, safeName, saveFile } from './saveFile'

describe('file names', () => {
  it('keeps letters and digits, any other run becomes one dash', () => {
    expect(safeName('Mia', 'gift')).toBe('Mia')
    expect(safeName('the elf', 'gift')).toBe('the-elf')
    expect(safeName('  Anne-Marie  O’Neil!! ', 'gift')).toBe('Anne-Marie-O-Neil')
    expect(safeName('../../etc/passwd', 'gift')).toBe('etc-passwd')
    expect(safeName('Zoë & Łukasz 2', 'gift')).toBe('Zoë-Łukasz-2')
    expect(safeName('a<b>c:d"e|f?g*h\\i', 'gift')).toBe('a-b-c-d-e-f-g-h-i')
  })

  it('falls back when nothing is left', () => {
    expect(safeName('🎁🎄', 'gift')).toBe('gift')
    expect(safeName('', 'reaction')).toBe('reaction')
    expect(safeName(' - . ', 'reaction')).toBe('reaction')
  })

  it('is at most 40 characters, with no dash at the end', () => {
    expect(safeName('a'.repeat(60), 'gift')).toBe('a'.repeat(40))
    expect(safeName(`${'a'.repeat(39)} bcd`, 'gift')).toBe('a'.repeat(39))
    expect([...safeName('𝒜'.repeat(50), 'gift')]).toHaveLength(40)
  })

  it('names the photo and the reaction', () => {
    expect(photoFileName('Mia')).toBe('gift-from-Mia.jpg')
    expect(photoFileName('Grandma Jo', 'image/jpeg')).toBe('gift-from-Grandma-Jo.jpg')
    expect(photoFileName('🎁')).toBe('gift-from-gift.jpg')
    expect(photoFileName('Mia', 'image/png')).toBe('gift-from-Mia.png')
    expect(photoFileName('Mia', 'image/webp')).toBe('gift-from-Mia.webp')
    expect(reactionFileName('Grandma Jo')).toBe('reaction-Grandma-Jo.gif')
    expect(reactionFileName('!!!')).toBe('reaction-reaction.gif')
  })
})

describe('saveFile', () => {
  const file = new File([new Uint8Array([1, 2, 3])], 'gift-from-Mia.jpg', { type: 'image/jpeg' })
  let anchor: { href: string; download: string; style: { display: string }; click: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }
  let appended: unknown[]

  const device = (o: { coarse: boolean; canShare?: (data: ShareData) => boolean; share?: (data: ShareData) => Promise<void> }) => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' && o.coarse }))
    vi.stubGlobal('navigator', { canShare: o.canShare, share: o.share })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    appended = []
    anchor = { href: '', download: '', style: { display: '' }, click: vi.fn(), remove: vi.fn() }
    vi.stubGlobal('document', {
      createElement: (tag: string) => (tag === 'a' ? anchor : null),
      body: { appendChild: (el: unknown) => appended.push(el) },
    })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:saved')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shares the file on a phone that can share files', async () => {
    const share = vi.fn(async () => undefined)
    const canShare = vi.fn(() => true)
    device({ coarse: true, canShare, share })
    await expect(saveFile(file)).resolves.toBe('shared')
    expect(canShare).toHaveBeenCalledWith({ files: [file] })
    expect(share).toHaveBeenCalledWith({ files: [file] })
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(anchor.click).not.toHaveBeenCalled()
  })

  it('calls share before anything is awaited (the tap still counts)', () => {
    const share = vi.fn(() => new Promise<void>(() => undefined))
    device({ coarse: true, canShare: () => true, share })
    void saveFile(file)
    expect(share).toHaveBeenCalledTimes(1)
  })

  it('takes a closed share sheet as a cancel, not a failure, and downloads nothing', async () => {
    const abort = Object.assign(new Error('Share canceled'), { name: 'AbortError' })
    device({ coarse: true, canShare: () => true, share: () => Promise.reject(abort) })
    await expect(saveFile(file)).resolves.toBe('cancelled')
    expect(anchor.click).not.toHaveBeenCalled()
  })

  it('passes any other share error on', async () => {
    const denied = Object.assign(new Error('Not allowed'), { name: 'NotAllowedError' })
    device({ coarse: true, canShare: () => true, share: () => Promise.reject(denied) })
    await expect(saveFile(file)).rejects.toBe(denied)
  })

  it.each([
    ['a phone that cannot share files', { coarse: true, canShare: () => false }],
    ['a browser with no Web Share', { coarse: true }],
    ['a computer, even one that can share files', { coarse: false, canShare: () => true }],
  ])('downloads on %s', async (_, o) => {
    const share = vi.fn(async () => undefined)
    device({ ...o, share })
    await expect(saveFile(file)).resolves.toBe('downloaded')
    expect(share).not.toHaveBeenCalled()
    expect(URL.createObjectURL).toHaveBeenCalledWith(file)
    expect(anchor.href).toBe('blob:saved')
    expect(anchor.download).toBe('gift-from-Mia.jpg')
    expect(appended).toEqual([anchor])
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(anchor.remove).toHaveBeenCalledTimes(1)
    // The object URL outlives the click, then goes.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:saved')
  })
})
