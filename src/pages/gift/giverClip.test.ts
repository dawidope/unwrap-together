import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import type { ClipState } from '../../../shared/protocol'
import { Reveal } from '../../ui/Reveal'
import { giverClipView, watchClip } from './giverClip'

describe('watchClip', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  /** A clip store that has nothing until `put`. */
  function server() {
    let frames: string[] | null = null
    const ask = vi.fn(async () => frames)
    return { ask, put: (f: string[]) => void (frames = f) }
  }

  it('asks at once, then every 5 s, and stops asking once the clip is there', async () => {
    const s = server()
    const onClip = vi.fn()
    watchClip({ ask: s.ask, onClip })
    await vi.advanceTimersByTimeAsync(0)
    expect(s.ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.ask).toHaveBeenCalledTimes(3)
    s.put(['a', 'b'])
    await vi.advanceTimersByTimeAsync(5000)
    expect(onClip).toHaveBeenCalledExactlyOnceWith(['a', 'b'])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(s.ask).toHaveBeenCalledTimes(4)
  })

  it('fetches at once when the room says the clip has arrived, without waiting for the next poll', async () => {
    const s = server()
    const onClip = vi.fn()
    const w = watchClip({ ask: s.ask, onClip })
    await vi.advanceTimersByTimeAsync(1000) // one second into the 5 s wait
    expect(s.ask).toHaveBeenCalledTimes(1)
    s.put(['a'])
    w.nudge()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.ask).toHaveBeenCalledTimes(2)
    expect(onClip).toHaveBeenCalledExactlyOnceWith(['a'])
    // The poll it replaced never fires.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(s.ask).toHaveBeenCalledTimes(2)
  })

  it('a nudge during a question already on its way asks once more after it', async () => {
    let answer!: (f: string[] | null) => void
    const ask = vi.fn(() => new Promise<string[] | null>((resolve) => (answer = resolve)))
    const onClip = vi.fn()
    const w = watchClip({ ask, onClip })
    w.nudge()
    expect(ask).toHaveBeenCalledTimes(1)
    answer(null) // written before the clip was
    await vi.advanceTimersByTimeAsync(0)
    expect(ask).toHaveBeenCalledTimes(2)
    answer(['a'])
    await vi.advanceTimersByTimeAsync(0)
    expect(onClip).toHaveBeenCalledExactlyOnceWith(['a'])
  })

  it('keeps the poll as a fallback: errors are asked past, up to the limit, and a nudge starts the count again', async () => {
    const ask = vi.fn(async (): Promise<string[] | null> => { throw new Error('offline') })
    const w = watchClip({ ask, onClip: vi.fn(), every: 100, tries: 3 })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(ask).toHaveBeenCalledTimes(3)
    w.nudge()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(ask).toHaveBeenCalledTimes(6)
  })

  it('says when it has given up, and a nudge starts it again', async () => {
    const s = server()
    const onGiveUp = vi.fn()
    const onClip = vi.fn()
    const w = watchClip({ ask: s.ask, onClip, onGiveUp, every: 100, tries: 3 })
    await vi.advanceTimersByTimeAsync(150)
    expect(onGiveUp).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(onGiveUp).toHaveBeenCalledTimes(1)
    s.put(['a'])
    w.nudge()
    await vi.advanceTimersByTimeAsync(0)
    expect(onClip).toHaveBeenCalledExactlyOnceWith(['a'])
    expect(onGiveUp).toHaveBeenCalledTimes(1)
  })

  it('says nothing after it is stopped', async () => {
    const s = server()
    const onClip = vi.fn()
    const w = watchClip({ ask: s.ask, onClip })
    s.put(['a'])
    w.stop()
    w.nudge()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onClip).not.toHaveBeenCalled()
    expect(s.ask).toHaveBeenCalledTimes(1)
  })
})

describe('giverClipView', () => {
  it('shows nothing until the room says the clip is on its way', () => {
    expect(giverClipView(undefined, null)).toBe('none')
    expect(giverClipView('none', null)).toBe('none')
    expect(giverClipView('none', [])).toBe('none')
  })
  it('a developing print while it is sending, and while it is there but not fetched yet', () => {
    expect(giverClipView('sending', null)).toBe('coming')
    expect(giverClipView('sent', null)).toBe('coming')
  })
  it('nothing again when the clip is said to be there but could not be fetched: no print develops for ever', () => {
    expect(giverClipView('sent', null, true)).toBe('none')
    // Still on its way is the room's to take back (the recipient's page failing or leaving), not the poll's.
    expect(giverClipView('sending', null, true)).toBe('coming')
    expect(giverClipView('sent', ['a'], true)).toBe('playing')
  })
  it('the clip once it is here, whatever the room says', () => {
    expect(giverClipView('sent', ['a'])).toBe('playing')
    expect(giverClipView('none', ['a'])).toBe('playing')
  })
})

describe('the tag once the gift is open', () => {
  const tag = (o: { role: 'giver' | 'recipient' | 'spectator'; clipState?: ClipState; clip?: string[] | null; clipLost?: boolean; consent?: { frames: string[] | null }; settled?: boolean; demo?: boolean }) =>
    renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(Reveal, {
        role: o.role, from: 'Ann', to: 'Bo', giftId: 'abcdefghij', caption: 'Opened together at 19:42', onReact: () => undefined,
        clipState: o.clipState, clip: o.clip, clipLost: o.clipLost, settled: o.settled, demo: o.demo,
        consent: o.consent && { frames: o.consent.frames, onDone: () => undefined },
      })),
    )
  const FRAME = 'data:image/jpeg;base64,AAAA'

  it('the giver sees a developing print and who is sending, while the clip is on its way', () => {
    const html = tag({ role: 'giver', clipState: 'sending' })
    expect(html).toContain('Bo is sending you their reaction…')
    expect(html).toContain('ut-developing')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('Save the reaction')
    // …and there is still a way onward under it.
    expect(html).toContain('Wrap another')
  })

  it('the giver is back at the plain tag if the clip was said to be there and never came', () => {
    const html = tag({ role: 'giver', clipState: 'sent', clipLost: true })
    expect(html).not.toContain('ut-reaction')
    expect(html).not.toContain('is sending')
    expect(html).toContain('Wrap another')
  })

  it('the print\'s button is named for what a tap does, with no pressed state beside it', () => {
    const html = tag({ role: 'giver', clipState: 'sent', clip: [FRAME, FRAME] })
    expect(html).toContain('aria-label="Pause the clip"')
    expect(html).not.toMatch(/ut-reaction-pic[^>]*aria-pressed/)
  })

  it('the giver sees the clip in the same print once it is here', () => {
    const html = tag({ role: 'giver', clipState: 'sent', clip: [FRAME, FRAME] })
    expect(html).toContain('Bo’s reaction')
    expect(html).toContain(`src="${FRAME}"`)
    expect(html).toContain('Save the reaction')
    expect(html).not.toContain('ut-developing')
    expect(html).not.toContain('is sending')
  })

  it('the giver is told nothing while there is nothing on its way', () => {
    for (const clipState of [undefined, 'none'] as const) {
      const html = tag({ role: 'giver', clipState })
      expect(html).not.toContain('ut-reaction')
      expect(html).not.toContain('reaction')
      expect(html).toContain('Wrap another')
    }
  })

  it('someone only watching sees nothing of the clip, whatever the room says', () => {
    for (const clipState of ['sending', 'sent'] as const) {
      const html = tag({ role: 'spectator', clipState, clip: [FRAME] })
      expect(html).not.toContain('ut-reaction')
      expect(html).not.toContain('reaction')
    }
  })

  it('the recipient sees only a developing print from the moment the gift is lit', () => {
    const html = tag({ role: 'recipient', consent: { frames: null }, settled: false })
    expect(html).toContain('ut-developing')
    expect(html).toContain('Keeping your reaction…')
    expect(html).toContain('Only on this device.')
    expect(html).not.toContain('Opened together')
    expect(html).not.toContain('Send to')
  })

  it('…then the clip playing in it, and the two choices under it', () => {
    const html = tag({ role: 'recipient', consent: { frames: [FRAME, FRAME] } })
    expect(html).toContain(`src="${FRAME}"`)
    expect(html).toContain('Send your reaction to Ann?')
    expect(html).toContain('Until you send it, it is only on this device.')
    expect(html).toContain('Delete it')
    expect(html).toContain('Send to Ann')
    expect(html).not.toContain('ut-developing')
  })

  it('a demo shows the recipient their own reaction and says nothing was uploaded', () => {
    const html = tag({ role: 'recipient', demo: true, consent: { frames: [FRAME] } })
    expect(html).toContain(`src="${FRAME}"`)
    expect(html).toContain('Your reaction.')
    expect(html).toContain('Nothing was uploaded.')
    expect(html).not.toContain('Send to')
  })
})
