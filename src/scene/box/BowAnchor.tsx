import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, type JSX } from 'react'
import { Vector3, type Group } from 'three'
import { bowAnchor } from '../anchors'

const at = new Vector3()

/**
 * Tells the page where the knot of the bow is on the screen (`bowAnchor` in `scene/anchors`),
 * every frame, for the twine the UI ties to it. Mount it inside the box, at the knot. `tied` says
 * whether there is still a bow there; once the ribbon is off, the anchor hides.
 */
export function BowAnchor(p: { position: [number, number, number]; tied(): boolean }): JSX.Element {
  const knot = useRef<Group>(null)

  useFrame(({ camera, size }) => {
    const g = knot.current
    if (!g || !p.tied()) return bowAnchor.set(0, 0, false)
    // The camera rig may have moved the camera this frame, after its matrices were last worked out:
    // bring them up to date, or the twine would trail the knot by a frame.
    camera.updateMatrixWorld()
    g.getWorldPosition(at).project(camera)
    // Behind the camera or off the canvas there is nothing to tie to.
    const seen = at.z > -1 && at.z < 1 && Math.abs(at.x) <= 1 && Math.abs(at.y) <= 1
    bowAnchor.set((at.x * 0.5 + 0.5) * size.width, (0.5 - at.y * 0.5) * size.height, seen)
  })

  useEffect(() => () => bowAnchor.set(0, 0, false), [])

  return <group ref={knot} position={p.position} />
}
