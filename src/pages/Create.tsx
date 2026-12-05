import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { LookId, Mode } from '../../shared/protocol'
import { ApiError, createGift, type CreatedGift } from '../lib/api'
import { prepareImage } from '../lib/image'
import { SetArtDefs } from '../ui/SetArt'
import { LIMITS, StepInside, type InsideValues } from './create/StepInside'
import { StepOpen } from './create/StepOpen'
import { Share } from './Share'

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
    if (e.status === 400) return e.message
    return 'Something went wrong on our side. Try again in a moment.'
  }
  return 'Couldn’t reach the server. Check your connection and try again.'
}

export default function Create() {
  const [params] = useSearchParams()
  const [step, setStep] = useState<1 | 2>(1)
  const [values, setValues] = useState<InsideValues>(() => ({
    to: (params.get('to') ?? '').slice(0, LIMITS.name),
    from: (params.get('from') ?? '').slice(0, LIMITS.name),
    message: '',
    note: '',
  }))
  const [photo, setPhoto] = useState<Blob>()
  const [photoUrl, setPhotoUrl] = useState<string>()
  const [photoBusy, setPhotoBusy] = useState(false)
  const [mode, setMode] = useState<Mode>('pinata')
  const [look, setLook] = useState<LookId>('bone-cinnabar')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [created, setCreated] = useState<CreatedGift>()

  useEffect(() => {
    if (!photo) return
    const url = URL.createObjectURL(photo)
    setPhotoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  useEffect(() => { window.scrollTo(0, 0) }, [step, created])

  async function pickPhoto(file: File) {
    setError('')
    setPhotoBusy(true)
    try {
      let blob = await prepareImage(file)
      if (blob.size > LIMITS.photoBytes) blob = await prepareImage(file, 1280, 0.7)
      if (blob.size > LIMITS.photoBytes) throw new Error('That photo is too large. Try a different one.')
      setPhoto(blob)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please choose a photo')
    } finally {
      setPhotoBusy(false)
    }
  }

  function next() {
    const problem = checkInside(values, !!photo)
    setError(problem)
    if (!problem) setStep(2)
  }

  async function wrap() {
    if (!photo || sending) return
    setError('')
    setSending(true)
    try {
      const note = values.note.trim()
      setCreated(await createGift({
        mode, look, photo,
        from: values.from.trim(), to: values.to.trim(), message: values.message.trim(),
        ...(note ? { note } : {}),
      }))
    } catch (e) {
      setError(explain(e))
    } finally {
      setSending(false)
    }
  }

  if (created) {
    return (
      <main className="ut desk">
        <SetArtDefs />
        <Share {...created} to={values.to.trim()} from={values.from.trim()} mode={mode} look={look} />
      </main>
    )
  }

  return (
    <main className="ut desk">
      <SetArtDefs />
      <form className="desk-col" noValidate onSubmit={(e) => { e.preventDefault(); if (step === 1) next(); else void wrap() }}>
        <div className="bar">
          {step === 1
            ? <Link to="/" aria-label="Back to the start">← Back</Link>
            : <button type="button" onClick={() => { setError(''); setStep(1) }} aria-label="Back to the gift">← Back</button>}
          <span className="mono">{step === 1 ? 'Step 1 of 2 · The gift' : 'Step 2 of 2 · The opening'}</span>
        </div>

        {step === 1 ? (
          <StepInside
            values={values} onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
            photoUrl={photoUrl} photoBytes={photo?.size} photoBusy={photoBusy} onPickPhoto={pickPhoto}
          />
        ) : (
          <StepOpen to={values.to} mode={mode} look={look} onMode={setMode} onLook={setLook} />
        )}

        <div className="grow form-gap" />
        <p className="form-err" role="alert">{error}</p>
        {step === 1 ? (
          <button className="btn btn-ink" type="submit" disabled={photoBusy}>
            <span>Next: how it opens</span><span className="arrow">→</span>
          </button>
        ) : (
          <button className="btn btn-ink" type="submit" disabled={sending}>
            <span>{sending ? 'Wrapping…' : 'Wrap it and get the links'}</span><span className="arrow">→</span>
          </button>
        )}
      </form>
    </main>
  )
}
