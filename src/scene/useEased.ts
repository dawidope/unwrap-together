import { useFrame } from '@react-three/fiber'
import { useRef, type RefObject } from 'react'
import { MathUtils } from 'three'

/**
 * Follows a value smoothly, settling in about `seconds`. A new target bends
 * the motion from wherever it is; it never starts over.
 */
export function useEased(target: number, seconds: number): RefObject<number> {
  const value = useRef(target)
  const goal = useRef(target)
  goal.current = target

  useFrame((_, delta) => {
    if (value.current === goal.current) return
    const next = MathUtils.damp(value.current, goal.current, 4.6 / seconds, Math.min(delta, 0.1))
    value.current = Math.abs(goal.current - next) < 0.002 ? goal.current : next
  }, -1)

  return value
}
