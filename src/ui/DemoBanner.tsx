import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import type { Mode } from '../../shared/protocol'
import { QrCode } from './QrCode'

/**
 * The demo's caption: an elf has the other end, and a phone can take it. On
 * a wide screen it sits beside the scene like a catalogue caption, QR and
 * all; on a phone it is a chip in the bottom band that opens the same card
 * on tap, as a sheet over the captions there, so the gift itself stays in view. Without `link` (the demo key is not on this device) only the first
 * sentence is left, and on a phone nothing.
 */
export function DemoBanner(p: {
  mode: Mode
  /** The giver's link for this demo gift, absolute; the QR carries it. */
  link?: string
  /** The elf, live. */
  portrait: ReactNode
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLElement>(null)
  const rope = p.mode === 'pinata'

  // A tap anywhere else, or Escape, puts the card away again.
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  return (
    <aside ref={root} className={`ut-demob${open ? ' ut-open' : ''}${p.link ? '' : ' ut-bare'}`} aria-label="Demo">
      {p.link && (
        <button type="button" className="ut-demob-chip ut-mono" aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" fill="currentColor">
            <path d="M0 0h5v5H0Zm1.5 1.500v2h2v-2ZM7 0h5v5H7Zm1.5 1.500v2h2v-2ZM0 7h5v5H0Zm1.5 1.500v2h2v-2ZM7 7h2v2H7Zm3 0h2v2h-2ZM7 10h2v2H7Zm3 0h2v2h-2Z" />
          </svg>
          <span>{rope ? 'Take the rope' : 'Take the ribbon'}</span>
        </button>
      )}
      <div className="ut-demob-card">
        <div className="ut-demob-text">
          <div className="ut-demob-who">
            {p.portrait}
            <span className="ut-mono">Demo · a server-side elf<br />has the other end</span>
          </div>
          <p>
            {rope ? 'An elf is holding the rope.' : 'An elf is holding the other end of the ribbon.'}
            {p.link && <> <b>Scan to hold it yourself&nbsp;→</b></>}
          </p>
        </div>
        {p.link && <QrCode value={p.link} label={`QR code: take the ${rope ? 'rope' : 'ribbon'} on your phone`} />}
        <button type="button" className="ut-demob-close ut-mono" onClick={() => setOpen(false)}>Close</button>
      </div>
    </aside>
  )
}
