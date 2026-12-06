import { describe, expect, it } from 'vitest'
import { AUDIO, callProfile } from './media'

const pixels = (v: MediaTrackConstraints) =>
  ((v.width as ConstrainULongRange).ideal ?? 0) * ((v.height as ConstrainULongRange).ideal ?? 0)
const fps = (v: MediaTrackConstraints) => v.frameRate as ConstrainDoubleRange

describe('callProfile', () => {
  it('keeps the high tier as it was: 640x480 at 24-30 fps, no bitrate cap, 480 px reaction frames', () => {
    const p = callProfile('high', false)
    expect(p.video).toMatchObject({ facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } })
    expect(p.maxBitrate).toBeUndefined()
    expect(p.reactionWidth).toBe(480)
    expect(p.micOn).toBe(true)
    expect(p.audio).toBe(AUDIO)
  })

  it('asks a low-tier phone for less: smaller, slower, capped, lighter reaction frames', () => {
    const low = callProfile('low', false)
    const high = callProfile('high', false)
    expect(low.video.facingMode).toBe('user')
    expect(pixels(low.video)).toBeLessThan(pixels(high.video))
    expect(fps(low.video).max).toBeLessThanOrEqual(20)
    expect(fps(low.video).ideal).toBeLessThanOrEqual(fps(low.video).max!)
    expect(low.maxBitrate).toBe(500_000)
    expect(low.reactionWidth).toBe(320)
    expect(low.reactionWidth).toBeLessThan(high.reactionWidth)
    // The camera itself gives at least as many pixels as a reaction frame keeps.
    expect((low.video.width as ConstrainULongRange).ideal).toBeGreaterThanOrEqual(low.reactionWidth)
    expect((high.video.width as ConstrainULongRange).ideal).toBeGreaterThanOrEqual(high.reactionWidth)
    expect(low.micOn).toBe(true)
  })

  it('starts the mic muted in the demo (two devices side by side would howl), on either tier', () => {
    expect(callProfile('high', true).micOn).toBe(false)
    expect(callProfile('low', true).micOn).toBe(false)
    // The picture is the same as for any gift.
    expect(callProfile('high', true).video).toEqual(callProfile('high', false).video)
    expect(callProfile('high', true).audio).toBe(AUDIO)
  })
})
