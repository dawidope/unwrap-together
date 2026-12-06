import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'

/** Object URL for the latest flipbook frame; revoked as soon as the next frame replaces it or the window goes. */
function useFrameUrl(frame: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!frame) {
      setUrl(undefined)
      return
    }
    const next = URL.createObjectURL(frame)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [frame])
  return url
}

/** A live picture. Always muted: the voice plays elsewhere, so the picture may start without a tap. */
function LiveVideo(p: { stream: MediaStream; mirrored?: boolean }): JSX.Element {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    v.srcObject = p.stream
    void v.play().catch(() => {
      /* starts once the page lets it */
    })
    return () => {
      v.srcObject = null
    }
  }, [p.stream])
  return <video ref={ref} className={p.mirrored ? 'ut-mirror' : undefined} muted playsInline autoPlay />
}

const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase()

/**
 * One face, framed like a print on the set: a hairline frame, a tally dot while the picture is live,
 * and a catalogue caption. It shows the live picture, else the flipbook's latest frame, else a
 * stand-in (the elf), else the initial; an empty seat is a dashed, breathing frame. A tap enlarges it.
 */
export function FaceWindow(p: {
  side: 'you' | 'them'
  name: string
  stream?: MediaStream
  frame?: Blob
  portrait?: ReactNode
  /** Nobody in this seat right now. */
  away?: boolean
  mirrored?: boolean
  live: boolean
  caption: string
  big: boolean
  onBig(): void
  /** Laid over the window's corner: the mic switch, on your own. */
  tool?: ReactNode
}): JSX.Element {
  const url = useFrameUrl(p.stream || p.away ? undefined : p.frame)
  const picture = p.away ? null : p.stream ? (
    <LiveVideo stream={p.stream} mirrored={p.mirrored} />
  ) : url ? (
    <img className={p.mirrored ? 'ut-mirror' : undefined} src={url} alt="" />
  ) : (
    p.portrait ?? null
  )
  return (
    <figure className={`ut-face ut-face-${p.side}${p.big ? ' ut-big' : ''}${p.away ? ' ut-away' : ''}`}>
      <div className="ut-face-slot">
        <button type="button" className="ut-face-win" aria-pressed={p.big} aria-label={`${p.caption}: ${p.big ? 'make smaller' : 'make bigger'}`} onClick={p.onBig}>
          {picture ?? <span className="ut-face-initial" aria-hidden="true">{initial(p.name)}</span>}
          {p.live && <span className="ut-tally" aria-hidden="true" />}
        </button>
        {p.tool}
      </div>
      <figcaption className="ut-mono" aria-hidden="true">{p.caption}</figcaption>
    </figure>
  )
}

/** The mic switch on your own window. The camera stays on; only the sound stops. */
export function MicButton(p: { on: boolean; onToggle(): void }): JSX.Element {
  return (
    <button type="button" className={p.on ? 'ut-face-mic' : 'ut-face-mic ut-off'} aria-pressed={!p.on} aria-label={p.on ? 'Mute your mic' : 'Unmute your mic'} onClick={p.onToggle}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <rect x="5.6" y="1.5" width="4.8" height="8.4" rx="2.4" fill="currentColor" />
        <path d="M3.4 7.6a4.6 4.6 0 0 0 9.2 0M8 12.2v2.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        {!p.on && <path d="M2.6 2.4 13.4 13.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
      </svg>
    </button>
  )
}
