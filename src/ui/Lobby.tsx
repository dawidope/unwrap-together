import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react'
import type { Role } from '../../shared/protocol'
import { sfx } from '../audio/sfx'
import { QrCode } from './QrCode'
import { Tag } from './Tag'
import { copyText } from '../lib/copyText'

/**
 * The waiting room, on the tag under the gift. The giver gets the
 * recipient's link again, three ways (a QR for the phone across the table,
 * share or copy, and a second tab); the recipient only has to wait. While this
 * side's camera is off, the tag says what it is for and has the button for it
 * (the browser asks only after that tap). Everything
 * here has to fit the band the Stage keeps free under the gift on a phone.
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
  /** Turns this side's camera and mic on; absent where there is nothing to turn on (blocked, none, only watching). */
  onCamera?: () => void
}): JSX.Element {
  const [said, setSaid] = useState<string>()
  // "We'll chime" is only true once the browser lets us make a sound, which takes a tap.
  const silent = useSyncExternalStore(sfx.subscribe, () => !sfx.running() && !sfx.muted())
  const chime = silent ? 'Tap anywhere for sound.' : 'We’ll chime.'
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

  const invite = !p.cameraOn && !!p.onCamera && p.role !== 'spectator'

  return (
    <Tag as="section" small className="ut-cue ut-lobby" aria-label="Waiting room">
      <h2 className="ut-wait">Waiting for {p.partner}<span className="ut-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></h2>
      {p.role === 'giver' ? (
        <>
          <div className="ut-lobby-send">
            <QrCode value={p.recipientLink} label={`QR code of ${p.to}’s link`} />
            <div className="ut-stack">
              <button type="button" className="ut-btn ut-btn-red" onClick={() => void sendAgain()}>Send the link again</button>
              <a className="ut-btn-s" href={`${p.recipientLink}?as=recipient`} target="_blank" rel="noreferrer">Open in another tab</a>
            </div>
          </div>
        </>
      ) : (
        <p className="ut-sub">
          {p.from} wrapped something for you. It only opens when you are both here; {silent ? 'tap anywhere for sound, and we’ll chime.' : 'we’ll chime.'}
        </p>
      )}
      {invite && (
        <div className="ut-caminvite">
          <p>
            {p.role === 'giver'
              ? `${p.to} sees your face as it opens.`
              : `${p.from} sees your face as it opens, and you can send them your reaction, only if you choose.`}
          </p>
          <button type="button" className="ut-btn-s" onClick={p.onCamera}>Turn on camera</button>
        </div>
      )}
      <div className="ut-foot" role="status">
        <span>{said ?? (p.role === 'giver' ? `Keep this page open. ${chime}` : `Room ${p.roomCode}`)}</span>
        {!said && !invite && <span>{p.cameraOn ? (p.role === 'giver' ? 'Camera and mic on' : 'Camera and mic on, never stored') : 'Camera and mic off'}</span>}
      </div>
    </Tag>
  )
}
