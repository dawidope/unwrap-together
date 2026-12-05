import type { JSX } from 'react'

/**
 * The climax is a film: two bars slide in as the star bursts or the lid pops,
 * and while time runs slow the speed is printed in the lower bar.
 */
export function Letterbox(p: { on: boolean; slow: boolean }): JSX.Element {
  return (
    <div className={p.on ? 'ut-letterbox ut-in' : 'ut-letterbox'} aria-hidden="true">
      <div className="ut-bar-top" />
      <div className="ut-bar-bottom">
        <span className={p.slow ? 'ut-speed ut-mono ut-show' : 'ut-speed ut-mono'}>0.1×</span>
      </div>
    </div>
  )
}
