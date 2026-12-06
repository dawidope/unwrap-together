import { useLayoutEffect, useRef, type ChangeEvent } from 'react'

export const LIMITS = { name: 40, message: 280, note: 120, photoBytes: 2.5 * 1024 * 1024 } as const

export interface InsideValues { to: string; from: string; message: string; note: string }

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Step 1, "What's inside?": the photo and the words. Whatever the giver types is set in handwriting, as it will be on the print. */
export function StepInside(p: {
  values: InsideValues
  onChange(patch: Partial<InsideValues>): void
  photoUrl?: string
  photoBytes?: number
  photoBusy: boolean
  /** The form was restored after a reload, but the photo itself could not be kept. */
  photoLost?: boolean
  onPickPhoto(file: File): void
}) {
  const { values: v, onChange } = p
  const area = useRef<HTMLTextAreaElement>(null)

  // The card grows with the message, one ruled line at a time.
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [v.message])

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // picking the same file again should still fire
    if (file) p.onPickPhoto(file)
  }

  return (
    <>
      <h1 className="ut-h-step">What’s inside?</h1>

      <div className="ut-photo-row">
        <label className={p.photoBusy ? 'ut-mini-pola ut-busy' : 'ut-mini-pola'} htmlFor="gift-photo">
          {p.photoUrl ? <img src={p.photoUrl} alt="Your photo" /> : <span className="ut-blank" aria-hidden="true">+</span>}
        </label>
        <div>
          <span className="ut-lab">{p.photoBusy ? 'Shrinking the photo…' : p.photoBytes ? `Photo, ${kb(p.photoBytes)}` : p.photoLost ? 'Choose the photo again' : 'Photo'}</span>
          <p>Shrunk on your phone before upload. Location data is removed.</p>
          <label className="ut-btn-s" htmlFor="gift-photo">{p.photoUrl ? 'Replace photo' : 'Choose a photo'}</label>
          <input id="gift-photo" className="ut-sr-only" type="file" accept="image/*" onChange={pick} />
        </div>
      </div>

      <div className="ut-two">
        <label className="ut-field">
          <span>To</span>
          <input value={v.to} onChange={(e) => onChange({ to: e.target.value })} maxLength={LIMITS.name}
            placeholder="Mia" autoComplete="off" autoCapitalize="words" enterKeyHint="next" />
        </label>
        <label className="ut-field">
          <span>From</span>
          <input value={v.from} onChange={(e) => onChange({ from: e.target.value })} maxLength={LIMITS.name}
            placeholder="Grandma" autoComplete="off" autoCapitalize="words" enterKeyHint="next" />
        </label>
      </div>

      <label className="ut-msg">
        <span className="ut-lab"><span>Your message, in your handwriting</span><span>{v.message.length} / {LIMITS.message}</span></span>
        <textarea ref={area} rows={3} value={v.message} onChange={(e) => onChange({ message: e.target.value })}
          maxLength={LIMITS.message} placeholder="Write it the way you’d say it." />
      </label>

      <label className="ut-field" style={{ marginTop: 14 }}>
        <span>A note for afterwards (optional)</span>
        <input value={v.note} onChange={(e) => onChange({ note: e.target.value })} maxLength={LIMITS.note}
          placeholder="Look in the garage." autoComplete="off" enterKeyHint="done" />
      </label>
    </>
  )
}
