import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { LookId, Mode } from '../../shared/protocol'
import { PresenceLine } from '../ui/PresenceLine'
import { BoxArt, PinataArt } from '../ui/SetArt'

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // No clipboard API on plain-http origins (a phone on the LAN dev server): use a selection.
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(el)
    el.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { /* stays false */ }
    el.remove()
    return ok
  }
}

/**
 * The second state of /new (the giver key is already remembered by the time this renders): two links that must never be confused, so they are two objects.
 * The recipient's link is a white gift tag you hand over; the giver's is a dark key card you keep.
 */
export function Share(p: {
  id: string; giverKey: string; recipientUrl: string; giverUrl: string
  to: string; from: string; mode?: Mode; look?: LookId
  /** Forget this gift's links on this screen and start a new one. */
  onWrapAnother?(): void
}) {
  const recipientLink = location.origin + p.recipientUrl
  const giverLink = location.origin + p.giverUrl
  const [flash, setFlash] = useState<{ which: 'tag' | 'share' | 'key'; text: string }>()
  const timer = useRef<number>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  function say(which: 'tag' | 'share' | 'key', text: string) {
    setFlash({ which, text })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setFlash(undefined), 2200)
  }

  async function copy(which: 'tag' | 'share' | 'key', link: string) {
    say(which, (await copyText(link)) ? 'Copied' : 'Press and hold the link to copy')
  }

  async function share() {
    if (!navigator.share) return copy('share', recipientLink)
    try {
      await navigator.share({
        title: 'Unwrap Together',
        text: `${p.from} wrapped a gift for you. It only opens when we are both there:`,
        url: recipientLink,
      })
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') await copy('share', recipientLink)
    }
  }

  const label = (which: 'tag' | 'share' | 'key', idle: string) => (flash?.which === which ? flash.text : idle)
  const mail = `mailto:?subject=${encodeURIComponent(`My link for ${p.to}’s gift`)}&body=${encodeURIComponent(
    `Keep this one to yourself. It is your end of the ribbon:\n${giverLink}\n\nThe link for ${p.to}:\n${recipientLink}\n`)}`

  return (
    <div className="ut-desk-col">
      {p.mode === 'pinata' ? (
        <div className="ut-share-set ut-set ut-set-eve" aria-hidden="true">
          <PinataArt viewBox="-150 70 690 380" slice look={p.look} />
          <div className="ut-crop ut-lt" />
        </div>
      ) : (
        <div className="ut-share-set ut-set ut-set-day" aria-hidden="true">
          <BoxArt viewBox="-45 165 510 320" slice look={p.look} />
          <div className="ut-crop" />
        </div>
      )}

      <h1 className="ut-h-step" style={{ margin: '0 0 12px', fontSize: 33 }}>Wrapped. Two links, <em>one each.</em></h1>

      <section className="ut-tag" aria-label={`Link for ${p.to}`}>
        <div className="ut-tag-cut" aria-hidden="true" />
        <h4>For {p.to}</h4>
        <div className="ut-url">{recipientLink.replace(/^https?:\/\//, '')}</div>
        <p>Send it however you like. It only opens when you are both there.</p>
        <div className="ut-row">
          <button type="button" className="ut-btn-s ut-fill" onClick={share}>{label('share', `Share with ${p.to}`)}</button>
          <button type="button" className="ut-btn-s" onClick={() => copy('tag', recipientLink)}>{label('tag', 'Copy link')}</button>
        </div>
      </section>

      <section className="ut-keycard" aria-label="Your own link">
        <span className="ut-lab ut-mono">Yours · keep it secret</span>
        <h4>Your end of the ribbon</h4>
        <div className="ut-url" aria-hidden="true">…/g/{p.id}?k=••••••••••</div>
        <p>This link is you. Don’t forward it. We’ve saved it on this device.</p>
        <div className="ut-row">
          <button type="button" className="ut-btn-s" onClick={() => copy('key', giverLink)}>{label('key', 'Copy my link')}</button>
          <a className="ut-btn-s" href={mail}>Email it to me</a>
        </div>
      </section>

      <div className="ut-share-wait">
        <PresenceLine you={{ name: p.from }} partner={{ name: p.to, online: false }} />
      </div>

      <div className="ut-grow ut-form-gap" />
      <Link className="ut-btn ut-btn-ink" to={p.giverUrl}><span>Go and wait for {p.to}</span><span className="ut-arrow">→</span></Link>
      {p.onWrapAnother && (
        <button type="button" className="ut-textlink ut-mono ut-share-again" onClick={p.onWrapAnother}><span>Wrap another gift</span></button>
      )}
      <span aria-live="polite" className="ut-sr-only">{flash?.text}</span>
    </div>
  )
}
