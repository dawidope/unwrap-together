import { Group, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { GIVER_TAIL_REST } from '../../../shared/boxRig'
import type { TailPoint } from '../../../shared/protocol'
import { LOOKS } from '../../looks'
import { createHands } from './hands'
import { BOX_CAMERA_TARGET, BOX_YAW } from './layout'
import { createRibbon } from './Ribbon'
import { createRings } from './rings'

function scene() {
  const ribbon = createRibbon(LOOKS['bone-cinnabar'])
  const hands = createHands(ribbon, createRings())
  const box = new Group()
  box.rotation.y = BOX_YAW
  box.updateMatrixWorld(true)
  const camera = new PerspectiveCamera(30, 412 / 915, 0.5, 80)
  camera.position.set(0, 2.5, 9)
  camera.lookAt(...BOX_CAMERA_TARGET)
  camera.updateMatrixWorld(true)
  const view = { camera, width: 412, height: 915 }
  const sent: [number, TailPoint | undefined][] = []
  let now = 10_000
  /** One frame at 60 a second, as the box runs it. */
  const frame = (role: 'giver' | 'recipient' | 'spectator' = 'recipient') => {
    now += 1000 / 60
    hands.update(1 / 60, now, role, true, box, view, (amount, p) => sent.push([amount, p]))
    ribbon.update(1 / 60)
  }
  return { ribbon, hands, box, view, sent, frame, time: () => now }
}

/** A hand that takes the giver's tail where it hangs and carries it about in front of the box, 0.6 units a second at most. */
const path = (ms: number): TailPoint => {
  const u = Math.min(1, ms / 1200)
  const out = u * u * (3 - 2 * u)
  return [-0.69 - 0.55 * out + 0.06 * Math.sin(ms / 300), 0.62 - 0.3 * out, 0.28 + 0.4 * out + 0.08 * Math.sin(ms / 410)]
}

describe('hands on the ribbon', () => {
  it("the partner's tail follows their real hand, wherever it goes", () => {
    const s = scene()
    const end = new Vector3()
    const start = s.time()
    let worst = 0
    for (let i = 0; i < 240; i++) {
      // Their reports come 25 times a second, the last of them 40 ms old at most.
      const ms = s.time() - start
      if (i % 2.4 < 1) s.hands.receive('giver', 0.4, s.time(), 'recipient', path(ms))
      s.frame()
      if (i < 45) continue
      // Past the first moments (the end goes to the hand, it does not jump there) it is where their hand
      // was a tenth of a second ago, to within a few centimetres.
      const then = path(s.time() - start - 110)
      worst = Math.max(worst, s.ribbon.end(0, end).distanceTo(new Vector3(...then)))
    }
    expect(worst).toBeLessThan(0.05)
    expect(s.ribbon.chains[0].pinStart).toBe(true)
    // Your own tail is not theirs to move.
    expect(s.ribbon.chains[1].pinStart).toBe(false)

    // They hold it without pulling: it stays in their hand.
    for (let i = 0; i < 60; i++) {
      if (i % 2.4 < 1) s.hands.receive('giver', 0, s.time(), 'recipient', [-1.2, 0.35, 0.7])
      s.frame()
    }
    expect(s.ribbon.end(0, end).distanceTo(new Vector3(-1.2, 0.35, 0.7))).toBeLessThan(0.02)

    // They let go while pulling hard (a pull of 0 with no position): the tail falls at once, and is not
    // taken up again by a guess at where a hand that pulls that hard would be.
    for (let i = 0; i < 12; i++) {
      if (i % 2.4 < 1) s.hands.receive('giver', 0.9, s.time(), 'recipient', [-1.2, 0.35, 0.7])
      s.frame()
    }
    s.hands.receive('giver', 0, s.time(), 'recipient')
    for (let i = 0; i < 30; i++) {
      s.frame()
      expect(s.ribbon.chains[0].pinStart).toBe(false)
    }
  })

  it('after a hand that said where it was has let go, one that cannot say is shown pulling straight out again', () => {
    const s = scene()
    const end = new Vector3()
    const home = s.ribbon.end(0, new Vector3()).clone()
    for (let i = 0; i < 30; i++) {
      if (i % 2.4 < 1) s.hands.receive('giver', 0.5, s.time(), 'recipient', [-1.2, 0.35, 0.7])
      s.frame()
    }
    s.hands.receive('giver', 0, s.time(), 'recipient')
    for (let i = 0; i < 120; i++) s.frame()
    expect(s.ribbon.chains[0].pinStart).toBe(false)
    // The giver's seat is taken by an older client: amounts only.
    for (let i = 0; i < 60; i++) {
      if (i % 6 === 0) s.hands.receive('giver', 0.9, s.time(), 'recipient')
      s.frame()
    }
    expect(s.ribbon.chains[0].pinStart).toBe(true)
    expect(s.ribbon.end(0, end).distanceTo(home)).toBeGreaterThan(0.3)
    // And when that one lets go, its end is dropped at once too.
    s.hands.receive('giver', 0, s.time(), 'recipient')
    s.frame()
    expect(s.ribbon.chains[0].pinStart).toBe(false)
  })

  it("the elf takes the giver's tail from where it hangs", () => {
    // The elf's hand starts from GIVER_TAIL_REST (shared/boxRig.ts, from the baked drape): a point half way
    // between where the tail's end hangs on the two tiers, so within a centimetre and a half of it on either.
    // If the drape changes and that point does not follow, the elf's tail would jump when it takes it.
    const rest = new Vector3(...GIVER_TAIL_REST)
    for (const low of [false, true]) {
      const rig = createRibbon(LOOKS['bone-cinnabar'], low)
      const end = new Vector3()
      expect(rig.end(0, end).distanceTo(rest)).toBeLessThan(0.015)
      // And after the tail has been pulled out, let go and has found its way back, not only as first mounted.
      for (let i = 0; i < 60; i++) {
        rig.hold(0, -1.25, 0.3, 0.66, 0.9)
        rig.update(1 / 60)
      }
      rig.drop(0)
      for (let i = 0; i < 300; i++) rig.update(1 / 60)
      expect(rig.chains[0].grip).toBe(1)
      expect(rig.end(0, end).distanceTo(rest)).toBeLessThan(0.015)
      rig.dispose()
    }
  })

  it('a hand that falls silent is let go of', () => {
    const s = scene()
    for (let i = 0; i < 30; i++) {
      if (i % 2.4 < 1) s.hands.receive('giver', 0.5, s.time(), 'recipient', [-1.2, 0.35, 0.7])
      s.frame()
    }
    expect(s.ribbon.chains[0].pinStart).toBe(true)
    for (let i = 0; i < 40; i++) s.frame()
    expect(s.ribbon.chains[0].pinStart).toBe(false)
  })

  it('a partner who does not say where their hand is still pulls, straight out', () => {
    const s = scene()
    const end = new Vector3()
    const home = s.ribbon.end(0, new Vector3()).clone()
    for (let i = 0; i < 60; i++) {
      if (i % 6 === 0) s.hands.receive('giver', 0.9, s.time(), 'recipient')
      s.frame()
    }
    expect(s.ribbon.chains[0].pinStart).toBe(true)
    expect(s.ribbon.end(0, end).distanceTo(home)).toBeGreaterThan(0.3)
  })

  it('your own hold is sent 25 times a second with where the end of your tail is; letting go sends no position', () => {
    const s = scene()
    const end = new Vector3()
    // A finger lands on the end of the recipient's tail and draws it down the screen.
    s.box.localToWorld(s.ribbon.end(1, end)).project(s.view.camera)
    const x = (end.x * 0.5 + 0.5) * s.view.width
    const y = (0.5 - end.y * 0.5) * s.view.height
    expect(s.hands.grab(x, y, 'recipient', s.box, s.view)).toBe(true)
    for (let i = 0; i < 60; i++) {
      s.hands.drag(x + i * 0.3, y + i * 1.2, s.box, s.view)
      s.frame()
    }
    // One second: 25 reports, give or take the frame they fall on.
    expect(s.sent.length).toBeGreaterThanOrEqual(23)
    expect(s.sent.length).toBeLessThanOrEqual(26)
    const [amount, p] = s.sent[s.sent.length - 1]
    expect(amount).toBeGreaterThan(0.3)
    s.ribbon.end(1, end)
    expect(p).toBeDefined()
    expect(new Vector3(...p!).distanceTo(end)).toBeLessThan(0.03)
    for (const [, at] of s.sent) for (const v of at!) expect(Number.isFinite(v) && Math.abs(v) <= 2).toBe(true)
    expect(s.hands.letGo('recipient')).toBe(true)
  })
})
