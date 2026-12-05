import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import type { LookId, Mode } from '../../shared/protocol'
import { ApiError, createGift, type CreatedGift } from '../lib/api'
import { prepareImage } from '../lib/image'
import { rememberGiverKey } from '../net/identity'
import { SetArtDefs } from '../ui/SetArt'
import { LIMITS, StepInside, type InsideValues } from './create/StepInside'
import { StepOpen } from './create/StepOpen'
import { Share } from './Share'

/** The finished gift, kept for this tab so the share screen survives a reload or a discarded tab. */
const RESULT_KEY = 'ut.lastCreated'
/** The unfinished form (text and choices only; the photo cannot be stored and is asked for again). */
const DRAFT_KEY = 'ut.draft'

interface Wrapped extends CreatedGift { to: string; from: string; mode: Mode; look: LookId }
interface Draft extends InsideValues { mode: Mode; look: LookId; hadPhoto: boolean }

function load<T>(key: string): Partial<T> | undefined {
  try {
    const raw = sessionStorage.getItem(key)
    const value: unknown = raw ? JSON.parse(raw) : undefined
    return value && typeof value === 'object' ? (value as Partial<T>) : undefined
  } catch {
    return undefined // storage blocked or corrupt: start clean
  }
}

function save(key: string, value: unknown): void {
  try {
    if (value === undefined) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
  } catch { /* private mode or full: the flow still works, it just will not survive a reload */ }
}

function loadWrapped(): Wrapped | undefined {
  const w = load<Wrapped>(RESULT_KEY)
  return w && typeof w.id === 'string' && typeof w.giverKey === 'string' && typeof w.recipientUrl === 'string' &&
    typeof w.giverUrl === 'string' ? ({ to: '', from: '', mode: 'pinata', look: 'bone-cinnabar', ...w } as Wrapped) : undefined
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

function checkInside(v: InsideValues, hasPhoto: boolean): string {
  if (!hasPhoto) return 'Add a photo of the gift first.'
  if (!v.to.trim()) return 'Who is it for? Fill in “To”.'
  if (!v.from.trim()) return 'Sign it: fill in “From”.'
  if (!v.message.trim()) return 'Write a few words to go with it.'
  return ''
}

function explain(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return 'Too many gifts from this network — try again in a bit.'
    if (e.status === 413) return 'That photo is too large — try another one.'
    if (e.status === 400 || e.status === 0) return e.message
    return 'Something went wrong on our side. Try again in a moment.'
  }
  return 'Couldn’t reach the server. Check your connection and try again.'
}

export default function Create() {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  // "Wrap one back" arrives with ?to=&from= and always starts a new gift.
  const [prefilled] = useState(() => params.has('to') || params.has('from'))
  const [draft] = useState(() => load<Draft>(DRAFT_KEY))

  const [created, setCreated] = useState<Wrapped | undefined>(() => (prefilled ? undefined : loadWrapped()))
  const [values, setValues] = useState<InsideValues>(() => ({
    to: text(params.get('to') ?? draft?.to, LIMITS.name),
    from: text(params.get('from') ?? draft?.from, LIMITS.name),
    message: text(draft?.message, LIMITS.message),
    note: text(draft?.note, LIMITS.note),
  }))
  const [photo, setPhoto] = useState<Blob>()
  const [photoUrl, setPhotoUrl] = useState<string>()
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoLost, setPhotoLost] = useState(() => draft?.hadPhoto === true)
  const [mode, setMode] = useState<Mode>(() => (draft?.mode === 'box' ? 'box' : 'pinata'))
  const [look, setLook] = useState<LookId>(() => draft?.look ?? 'bone-cinnabar')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const pickSeq = useRef(0)

  // Step 2 is a history entry on the same URL, so the system back gesture returns to step 1
  // with the photo and the words intact. Without a photo (reloaded tab) there is no step 2.
  const step: 1 | 2 = (location.state as { step?: number } | null)?.step === 2 && photo ? 2 : 1

  useEffect(() => { if (prefilled) save(RESULT_KEY, undefined) }, [prefilled])

  useEffect(() => {
    if (!photo) { setPhotoUrl(undefined); return }
    const url = URL.createObjectURL(photo)
    setPhotoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  useEffect(() => {
    if (!created) save(DRAFT_KEY, { ...values, mode, look, hadPhoto: !!photo || photoLost } satisfies Draft)
  }, [created, values, mode, look, photo, photoLost])

  useEffect(() => { window.scrollTo(0, 0) }, [step, created])

  async function pickPhoto(file: File) {
    const seq = ++pickSeq.current // a slower, earlier pick must not overwrite a later one
    setError('')
    setPhotoBusy(true)
    try {
      let blob = await prepareImage(file)
      if (blob.size > LIMITS.photoBytes) blob = await prepareImage(file, 1280, 0.7)
      if (blob.size > LIMITS.photoBytes) throw new Error('That photo is too large — try another one.')
      if (seq !== pickSeq.current) return
      setPhoto(blob)
      setPhotoLost(false)
    } catch (e) {
      if (seq === pickSeq.current) setError(e instanceof Error ? e.message : 'Please choose a photo')
    } finally {
      if (seq === pickSeq.current) setPhotoBusy(false)
    }
  }

  function next() {
    const problem = photoBusy ? 'The photo is still being prepared. One moment.' : checkInside(values, !!photo)
    setError(problem)
    if (!problem) navigate(location.pathname + location.search, { state: { step: 2 } })
  }

  async function wrap() {
    if (!photo || sending) return
    setError('')
    setSending(true)
    try {
      const note = values.note.trim()
      const to = values.to.trim(), from = values.from.trim()
      const gift = await createGift({ mode, look, photo, from, to, message: values.message.trim(), ...(note ? { note } : {}) })
      try { rememberGiverKey(gift.id, gift.giverKey) } catch { /* storage blocked: the key card still holds the link */ }
      const wrapped: Wrapped = { ...gift, to, from, mode, look }
      save(RESULT_KEY, wrapped)
      save(DRAFT_KEY, undefined)
      setCreated(wrapped)
      navigate('/new', { replace: true }) // drop the step-2 entry and any ?to=&from= prefill
    } catch (e) {
      setError(explain(e))
    } finally {
      setSending(false)
    }
  }

  function wrapAnother() {
    save(RESULT_KEY, undefined)
    setCreated(undefined)
    setPhoto(undefined)
    setPhotoLost(false)
    setValues((v) => ({ to: '', from: created?.from || v.from, message: '', note: '' }))
    setError('')
  }

  if (created) {
    return (
      <main className="ut ut-desk">
        <SetArtDefs />
        <Share {...created} onWrapAnother={wrapAnother} />
      </main>
    )
  }

  return (
    <main className="ut ut-desk">
      <SetArtDefs />
      <form className="ut-desk-col" noValidate onSubmit={(e) => { e.preventDefault(); if (step === 1) next(); else void wrap() }}>
        <div className="ut-bar">
          {step === 1
            ? <Link to="/" aria-label="Back to the start">← Back</Link>
            : <button type="button" onClick={() => { setError(''); navigate(-1) }} aria-label="Back to the gift">← Back</button>}
          <span className="ut-mono">{step === 1 ? 'Step 1 of 2 · The gift' : 'Step 2 of 2 · The opening'}</span>
        </div>

        {step === 1 ? (
          <StepInside
            values={values} onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
            photoUrl={photoUrl} photoBytes={photo?.size} photoBusy={photoBusy} photoLost={photoLost && !photo}
            onPickPhoto={pickPhoto}
          />
        ) : (
          <StepOpen to={values.to} mode={mode} look={look} onMode={setMode} onLook={setLook} />
        )}

        <div className="ut-grow ut-form-gap" />
        <p className="ut-form-err" role="alert">{error}</p>
        {step === 1 ? (
          <button className="ut-btn ut-btn-ink" type="submit">
            <span>Next: how it opens</span><span className="ut-arrow">→</span>
          </button>
        ) : (
          <button className="ut-btn ut-btn-ink" type="submit" disabled={sending}>
            <span>{sending ? 'Wrapping…' : 'Wrap it and get the links'}</span><span className="ut-arrow">→</span>
          </button>
        )}
      </form>
    </main>
  )
}
