import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react'
import type { Role } from '../../shared/protocol'
import { sfx } from '../audio/sfx'
import { QrCode } from './QrCode'
import { copyText } from '../lib/copyText'

/**
 * The waiting room, printed on the backdrop under the gift. The giver gets the
 * recipient's link again, three ways (a QR for the phone across the table,
 * share or copy, and a second tab); the recipient only has to wait. Everything
 * here has to fit the 230 px the Stage keeps free under the gift on a phone.
 */
export function Lobby(p: {
  role: Role
  /** Who we are waiting for. */
  partner: string
  from: string
  to: string
  /** The recipient's link, absolute. */
  recipientLink: string
  roomCode: string
  cameraOn: boolean
}): JSX.Element {
  const [said, setSaid] = useState<string>()
  // "We'll chime" is only true once the browser lets us make a sound, which takes a tap.
  const silent = useSyncExternalStore(sfx.subscribe, () => !sfx.running() && !sfx.muted())
  const chime = silent ? 'Tap anywhere for sound' : 'we’ll chime'
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function say(text: string) {
    setSaid(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSaid(undefined), 2400)
  }

  async function sendAgain() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Unwrap Together',
          text: `${p.from} wrapped a gift for you. It only opens when we are both there:`,
          url: p.recipientLink,
        })
        return
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return
      }
    }
    say((await copyText(p.recipientLink)) ? 'Link copied. Paste it to ' + p.to + '.' : 'Press and hold the QR to copy the link')
  }

  return (
    <section className="ut-lobby" aria-label="Waiting room">
      <h2 className="ut-wait">Waiting for <em>{p.partner}</em><span className="ut-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></h2>
      {p.role === 'giver' ? (
        <>
          <div className="ut-lobby-send">
            <QrCode value={p.recipientLink} label={`QR code of ${p.to}’s link`} />
            <div className="ut-stack">
              <button type="button" className="ut-btn ut-btn-ink" onClick={() => void sendAgain()}>
                <span>Send the link again</span><span className="ut-arrow">→</span>
              </button>
              <a className="ut-btn-s" href={`${p.recipientLink}?as=recipient`} target="_blank" rel="noreferrer">Open in another tab</a>
            </div>
          </div>
        </>
      ) : (
        <p className="ut-sub">
          {p.from} wrapped something for you. It only opens when you are both here; {silent ? 'tap anywhere for sound, and we’ll chime.' : 'we’ll chime.'}
        </p>
      )}
      <div className="ut-foot ut-mono" role="status">
        <span>{said ?? (p.role === 'giver' ? `Keep this page open · ${chime}` : `Room ${p.roomCode}`)}</span>
        {!said && <span>{p.cameraOn ? (p.role === 'giver' ? 'Camera & mic on' : 'Camera & mic on · never stored') : 'Camera & mic off'}</span>}
      </div>
    </section>
  )
}
