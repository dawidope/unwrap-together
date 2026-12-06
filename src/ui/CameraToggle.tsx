import type { JSX } from 'react'
import type { MediaFailure } from '../camera/media'

/**
 * The call's one switch: camera and mic together, off until asked. Once the browser refuses (or there
 * is nothing to switch on), it says so and steps aside.
 */
export function CameraToggle(p: { on: boolean; onChange(on: boolean): void; failure: MediaFailure | null }): JSX.Element {
  if (p.failure) {
    return <p className="ut-cam ut-mono" role="status">{p.failure === 'blocked' ? 'Camera blocked — emoji only' : 'No camera — emoji only'}</p>
  }
  return (
    <button type="button" className="ut-cam ut-mono" role="switch" aria-checked={p.on} onClick={() => p.onChange(!p.on)}>
      <span className={p.on ? 'ut-cam-dot ut-on' : 'ut-cam-dot'} aria-hidden="true" />
      Camera &amp; mic
      <span className="ut-cam-state" aria-hidden="true">{p.on ? 'On' : 'Off'}</span>
    </button>
  )
}
