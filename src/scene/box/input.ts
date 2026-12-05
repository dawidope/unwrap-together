import { Raycaster, Vector2, type Camera, type Ray } from 'three'

/**
 * One finger on the canvas (touch, pen or mouse). Positions are CSS px from
 * the top left of the canvas. `down` says whether the finger is taken; only
 * then do `move` and `up` follow. Returns the function that detaches it.
 */
export function attachInput(
  el: HTMLElement,
  o: { down(x: number, y: number): boolean; move(x: number, y: number): void; up(): void },
): () => void {
  const touchAction = el.style.touchAction
  el.style.touchAction = 'none'
  let pointer: number | null = null
  let left = 0
  let top = 0

  const down = (e: PointerEvent) => {
    if (pointer !== null) return
    const box = el.getBoundingClientRect()
    left = box.left
    top = box.top
    if (!o.down(e.clientX - left, e.clientY - top)) return
    pointer = e.pointerId
    el.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (e.pointerId === pointer) o.move(e.clientX - left, e.clientY - top)
  }
  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return
    pointer = null
    o.up()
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
    if (pointer !== null) o.up()
  }
}

const raycaster = new Raycaster()
const ndc = new Vector2()

/** The ray under a point of the canvas, in world space. The ray is reused between calls. */
export function pointerRay(x: number, y: number, view: { camera: Camera; width: number; height: number }): Ray {
  ndc.set((x / view.width) * 2 - 1, 1 - (y / view.height) * 2)
  raycaster.setFromCamera(ndc, view.camera)
  return raycaster.ray
}
