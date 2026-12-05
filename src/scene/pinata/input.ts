import { Raycaster, Sphere, Vector2, type Camera, type Vector3 } from 'three'
import type { Role } from '../../../shared/protocol'
import { clampUnit } from '../../../shared/rules'
import { swipeToSwing } from './swing'

/** The recipient's swipe must cross this sphere around the centre of the star to hit. */
const HIT_RADIUS = 0.5
/** A swipe is read at the latest after this long, even if the finger stays down. */
const SWIPE_MAX_MS = 450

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

  const raycaster = new Raycaster()
  const ndc = new Vector2()
  const target = new Sphere()
  let pointer: number | null = null
  let left = 0
  let top = 0
  let fromX = 0
  let fromY = 0
  let grabX = 0
  let grabY = 0
  let points: { x: number; y: number; t: number }[] = []

  const endSwipe = () => {
    const path = points
    points = []
    pointer = null
    const swing = swipeToSwing(path)
    if (!swing) return

    // Did the stick cross the star, where the star is now?
    const { camera, width, height } = o.view()
    target.set(o.star, HIT_RADIUS)
    let hit = false
    for (let i = 0; i < path.length && !hit; i++) {
      ndc.set((path[i].x / width) * 2 - 1, 1 - (path[i].y / height) * 2)
      raycaster.setFromCamera(ndc, camera)
      hit = raycaster.ray.intersectsSphere(target)
    }
    o.onSwing({ hit, power: swing.power, dir: swing.dir })
  }

  const down = (e: PointerEvent) => {
    const { role, interactive } = o.who()
    if (!interactive || pointer !== null || (role !== 'giver' && role !== 'recipient')) return
    pointer = e.pointerId
    el.setPointerCapture(e.pointerId)
    const box = el.getBoundingClientRect()
    left = box.left
    top = box.top
    fromX = e.clientX
    fromY = e.clientY
    grabX = o.rope.x
    grabY = o.rope.y
    if (role === 'recipient') {
      points = [{ x: e.clientX - left, y: e.clientY - top, t: e.timeStamp }]
      o.onSwipeStart(points[0].x, points[0].y)
    }
  }

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return
    if (points.length) {
      const x = e.clientX - left
      const y = e.clientY - top
      points.push({ x, y, t: e.timeStamp })
      o.onSwipeMove(x, y)
      if (e.timeStamp - points[0].t > SWIPE_MAX_MS) endSwipe()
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
    if (points.length) endSwipe()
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
