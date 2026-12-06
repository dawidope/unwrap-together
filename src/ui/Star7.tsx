import type { CSSProperties, JSX } from 'react'

/** The posadas star, seven points, as a rubber stamp would print it. */
export function Star7(p: { className?: string; style?: CSSProperties }): JSX.Element {
  return (
    <svg className={p.className} style={p.style} viewBox="0 0 32 32" aria-hidden="true">
      <path fill="currentColor" d="M16 2l3.300 8.200 8.500-2.500-4.300 7.700 7.300 5-8.700 1.400.600 8.800L16 24.600l-6.700 6 .600-8.800-8.700-1.400 7.300-5-4.300-7.700 8.500 2.500z" />
    </svg>
  )
}
