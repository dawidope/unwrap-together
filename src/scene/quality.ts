export type Tier = 'high' | 'low'

export const tierSettings: Record<
  Tier,
  { dpr: [number, number]; dof: boolean; particleScale: number; shadowMap: number }
> = {
  high: { dpr: [1, 2], dof: true, particleScale: 1, shadowMap: 2048 },
  low: { dpr: [1, 1.5], dof: false, particleScale: 0.5, shadowMap: 1024 },
}

/**
 * Picks the render budget for this device.
 * `?q=high|low` wins; otherwise a touch device with a short side under 820 px,
 * or any machine with 4 cores or fewer, gets the low tier.
 */
export function getQualityTier(): Tier {
  const forced = new URLSearchParams(location.search).get('q')
  if (forced === 'high' || forced === 'low') return forced

  const touch = (navigator.maxTouchPoints ?? 0) > 0
  if (touch && Math.min(screen.width, screen.height) < 820) return 'low'
  if ((navigator.hardwareConcurrency ?? 8) <= 4) return 'low'
  return 'high'
}
