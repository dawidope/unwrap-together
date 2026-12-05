import { Vector3, type Camera } from 'three'
import type { Role } from '../../../shared/protocol'
import { clampUnit } from '../../../shared/rules'
import { TIP_D } from './star'
import { SwipeTracker, pathCrossesCircle } from './swing'

/**
 * The recipient's swipe must cross this circle around the centre of the star
 * to hit, in world units: out to just short of the tips of the cones.
 */
const HIT_RADIUS = TIP_D * 0.94

/**
 * Fingers on the canvas (touch, pen and mouse alike): the giver drags the
 * rope, the recipient swipes the stick. Returns the function that detaches it.
 *
 * Positions handed to the callbacks are CSS px from the top left of the canvas.
 */
export function attachInput(
  el: HTMLElement,
  o: {
    /** Who is playing, and whether input counts at all right now. */
    who(): { role: Role; interactive: boolean }
    view(): { camera: Camera; width: number; height: number }
    /** Where the rope is held, in [-1, 1]; the giver's drag writes to it. */
    rope: { x: number; y: number }
    onRope(): void
    /** Centre of the star, in world space, kept up to date by the scene. */
    star: Vector3
    onSwipeStart(x: number, y: number): void
    onSwipeMove(x: number, y: number): void
    /** Called once per swipe that is long enough to be a swing. `dir` is in screen axes. */
    onSwing(s: { hit: boolean; power: number; dir: [number, number] }): void
  },
): () => void {
  const touchAction = el.style.touchAction
  el.style.touchAction = 'none'

  const tracker = new SwipeTracker()
  const centre = new Vector3()
  const rim = new Vector3()
  let pointer: number | null = null
  let swiping = false
  let left = 0
  let top = 0
  let fromX = 0
  let fromY = 0
  let grabX = 0
  let grabY = 0

  const endSwipe = () => {
    // Did the stick cross the star, where the star is now? Asked on the screen,
    // segment by segment, so a fast flick between two samples still counts.
    const { camera, width, height } = o.view()
    centre.copy(o.star).project(camera)
    rim.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(HIT_RADIUS).add(o.star).project(camera)
    const cx = (centre.x * 0.5 + 0.5) * width
    const cy = (0.5 - centre.y * 0.5) * height
    const radius = Math.hypot((rim.x - centre.x) * 0.5 * width, (rim.y - centre.y) * 0.5 * height)
    const hit = pathCrossesCircle(tracker.path(), cx, cy, radius)

    const swing = tracker.end()
    swiping = false
    pointer = null
    if (swing) o.onSwing({ hit, power: swing.power, dir: swing.dir })
  }

  const down = (e: PointerEvent) => {
    const { role, interactive } = o.who()
    if (!interactive || pointer !== null || (role !== 'giver' && role !== 'recipient')) return
    pointer = e.pointerId
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // The pointer is already gone; the drag just ends at the edge of the canvas then.
    }
    const box = el.getBoundingClientRect()
    left = box.left
    top = box.top
    fromX = e.clientX
    fromY = e.clientY
    grabX = o.rope.x
    grabY = o.rope.y
    if (role === 'recipient') {
      swiping = true
      tracker.begin({ x: e.clientX - left, y: e.clientY - top, t: e.timeStamp })
      o.onSwipeStart(e.clientX - left, e.clientY - top)
    }
  }

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return
    if (swiping) {
      const x = e.clientX - left
      const y = e.clientY - top
      o.onSwipeMove(x, y)
      if (tracker.add({ x, y, t: e.timeStamp })) endSwipe()
    } else if (o.who().role === 'giver') {
      // A drag of 40% of the width (30% of the height) takes the rope from the middle to its limit.
      const { width, height } = o.view()
      o.rope.x = clampUnit(grabX + (e.clientX - fromX) / (width * 0.4))
      o.rope.y = clampUnit(grabY - (e.clientY - fromY) / (height * 0.3))
      o.onRope()
    }
  }

  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return
    if (swiping) endSwipe()
    pointer = null
  }

  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  return () => {
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
    el.style.touchAction = touchAction
  }
}
