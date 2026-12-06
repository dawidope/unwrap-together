import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { photoFileName, prepared, reactionFileName, safeName, saveFile, savePrepared } from './saveFile'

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

describe('prepared', () => {
  const file = new File([new Uint8Array([1])], 'reaction-Mia.gif', { type: 'image/gif' })

  it('makes the file once, however often it is asked', async () => {
    const make = vi.fn(async () => file)
    const p = prepared(make)
    expect(p.ready()).toBeNull()
    const [a, b] = await Promise.all([p.prepare(), p.prepare()])
    expect(a).toBe(file)
    expect(b).toBe(file)
    await p.prepare()
    expect(make).toHaveBeenCalledTimes(1)
    expect(p.ready()).toBe(file)
  })

  it('tries again after a failure', async () => {
    const make = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(file)
    const p = prepared(make)
    await expect(p.prepare()).rejects.toThrow('offline')
    expect(p.ready()).toBeNull()
    await expect(p.prepare()).resolves.toBe(file)
    expect(make).toHaveBeenCalledTimes(2)
  })
})

describe('savePrepared', () => {
  const file = new File([new Uint8Array([1])], 'gift-from-Mia.jpg', { type: 'image/jpeg' })
  const deferred = () => {
    let resolve!: (f: File) => void
    const promise = new Promise<File>((r) => (resolve = r))
    return { promise, resolve }
  }
  let share: ReturnType<typeof vi.fn>

  beforeEach(() => {
    share = vi.fn(async () => undefined)
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    vi.stubGlobal('navigator', { canShare: () => true, share })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('hands a ready file to the share sheet straight from the tap, with no "Saving…"', async () => {
    const p = prepared(async () => file)
    await p.prepare()
    const slow = vi.fn(async () => undefined)
    const saving = savePrepared(p, slow)
    expect(share).toHaveBeenCalledWith({ files: [file] }) // before anything was awaited
    expect(slow).not.toHaveBeenCalled()
    await expect(saving).resolves.toBe('shared')
  })

  it('says "Saving…" first when the file is not ready, then makes and shares it', async () => {
    const made = deferred()
    const order: string[] = []
    const p = prepared(() => {
      order.push('make')
      return made.promise
    })
    share.mockImplementation(async () => void order.push('share'))
    const saving = savePrepared(p, async () => void order.push('slow'))
    await Promise.resolve()
    expect(order).toEqual(['slow', 'make'])
    made.resolve(file)
    await expect(saving).resolves.toBe('shared')
    expect(order).toEqual(['slow', 'make', 'share'])
  })

  it('waits for a file already being made instead of making another', async () => {
    const made = deferred()
    const make = vi.fn(() => made.promise)
    const p = prepared(make)
    void p.prepare() // the early start
    const saving = savePrepared(p, async () => undefined)
    made.resolve(file)
    await expect(saving).resolves.toBe('shared')
    expect(make).toHaveBeenCalledTimes(1)
  })

  it('keeps the file when the phone refuses a late share, so the next tap shares it at once', async () => {
    const denied = Object.assign(new Error('Not allowed'), { name: 'NotAllowedError' })
    share.mockRejectedValueOnce(denied)
    const make = vi.fn(async () => file)
    const p = prepared(make)
    await expect(savePrepared(p, async () => undefined)).rejects.toBe(denied)
    const slow = vi.fn(async () => undefined)
    const again = savePrepared(p, slow)
    expect(share).toHaveBeenCalledTimes(2) // synchronously, on the second tap
    await expect(again).resolves.toBe('shared')
    expect(slow).not.toHaveBeenCalled()
    expect(make).toHaveBeenCalledTimes(1)
  })
})
