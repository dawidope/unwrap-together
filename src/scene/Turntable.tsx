import { useFrame } from '@react-three/fiber'
import { useRef, type JSX, type ReactNode } from 'react'
import type { Group } from 'three'

/** Radians per second the gift turns while it waits. */
const TURN = 0.22

/**
 * Turns what stands on it slowly while `turning`, and brings it back to face
 * the camera, the short way round, when the waiting is over.
 */
export function Turntable(p: { turning: boolean; children: ReactNode }): JSX.Element {
  const table = useRef<Group>(null)
  useFrame((_, delta) => {
    const g = table.current
    if (!g) return
    const dt = Math.min(delta, 1 / 30)
    if (p.turning) {
      g.rotation.y = (g.rotation.y + TURN * dt) % (Math.PI * 2)
    } else if (g.rotation.y !== 0) {
      const home = g.rotation.y > Math.PI ? Math.PI * 2 : 0
      g.rotation.y += (home - g.rotation.y) * (1 - Math.exp(-dt * 5))
      if (Math.abs(home - g.rotation.y) < 0.002) g.rotation.y = 0
    }
  })
  return <group ref={table}>{p.children}</group>
}
