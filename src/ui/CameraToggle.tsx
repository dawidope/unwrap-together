import type { JSX } from 'react'

/** The lobby's camera switch. Off until asked; once the browser refuses, it says so and steps aside. */
export function CameraToggle(p: { on: boolean; onChange(on: boolean): void; denied: boolean }): JSX.Element {
  if (p.denied) return <p className="ut-cam ut-mono" role="status">Camera blocked — emoji only</p>
  return (
    <button type="button" className="ut-cam ut-mono" role="switch" aria-checked={p.on} onClick={() => p.onChange(!p.on)}>
      <span className={p.on ? 'ut-cam-dot ut-on' : 'ut-cam-dot'} aria-hidden="true" />
      Camera
      <span className="ut-cam-state" aria-hidden="true">{p.on ? 'On' : 'Off'}</span>
    </button>
  )
}
