import { describe, expect, it, vi } from 'vitest'
import { createAnchor } from './anchors'

describe('a screen anchor', () => {
  it('starts hidden and tells a new listener so at once', () => {
    const anchor = createAnchor()
    const heard = vi.fn()
    anchor.subscribe(heard)
    expect(heard).toHaveBeenCalledTimes(1)
    expect(anchor.get()).toEqual({ x: 0, y: 0, visible: false })
  })

  it('tells listeners when it moves, and not when it barely does', () => {
    const anchor = createAnchor()
    const heard = vi.fn()
    anchor.subscribe(heard)
    anchor.set(100, 50, true)
    anchor.set(100.1, 50.1, true)
    expect(heard).toHaveBeenCalledTimes(2)
    expect(anchor.get()).toEqual({ x: 100, y: 50, visible: true })
    anchor.set(101, 50, true)
    expect(heard).toHaveBeenCalledTimes(3)
  })

  it('keeps its last place when it hides, and says so once', () => {
    const anchor = createAnchor()
    anchor.set(100, 50, true)
    const heard = vi.fn()
    anchor.subscribe(heard)
    anchor.set(0, 0, false)
    anchor.set(0, 0, false)
    expect(heard).toHaveBeenCalledTimes(2)
    expect(anchor.get()).toEqual({ x: 100, y: 50, visible: false })
  })

  it('stops telling a listener that has unsubscribed', () => {
    const anchor = createAnchor()
    const heard = vi.fn()
    const off = anchor.subscribe(heard)
    off()
    anchor.set(5, 5, true)
    expect(heard).toHaveBeenCalledTimes(1)
  })
})

describe('a listener that leaves while being told', () => {
  it('does not stop the others from hearing', () => {
    const anchor = createAnchor()
    const second = vi.fn()
    let off: (() => void) | undefined
    // Leaves the second time it is told: the first time is the call at subscription.
    off = anchor.subscribe((a) => {
      if (a.visible) off?.()
    })
    anchor.subscribe(second)
    anchor.set(9, 9, true)
    expect(second).toHaveBeenCalledTimes(2)
  })
})
