import { useEffect, useRef, useState, type JSX } from 'react'
import { prepared, savePrepared } from '../lib/saveFile'

type State = 'idle' | 'saving' | 'failed'

/** Resolves once the browser has painted, so "Saving…" is on the screen before the wait. */
const afterPaint = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))

/** How long the file may wait for a quiet moment before it is made anyway, in ms. */
const QUIET_WITHIN_MS = 1500

/** Runs `run` in the page's next quiet moment (at the latest after `within` ms); returns a cancel. */
function whenQuiet(run: () => void, within: number): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: within })
    return () => cancelIdleCallback(id)
  }
  const timer = setTimeout(run, Math.min(within, 500)) // Safari: no idle callback
  return () => clearTimeout(timer)
}

/**
 * A button that saves a file made on this device (`saveFile`: the share sheet on a phone, a
 * download on a computer). The file is made ahead: in a quiet moment after the button appears,
 * or as soon as a finger or the focus is on it. So the tap hands a ready file to the share sheet
 * at once, while the phone still counts it as the user's. If the tap comes first, the button says
 * "Saving…" while the file is made, then saves it (`savePrepared`). A failure says so on the button.
 *
 * `make` is used as it is when the file is first made: give the button a new `key` to start over.
 */
export function SaveButton(p: { label: string; make(): Promise<File> }): JSX.Element {
  const [state, setState] = useState<State>('idle')
  // "Saving…" is shorter than the label: the button keeps its width meanwhile, so nothing beside it moves.
  const [width, setWidth] = useState<number>()
  const make = useRef(p.make)
  useEffect(() => {
    make.current = p.make
  })
  const [file] = useState(() => prepared(() => make.current()))
  const busy = useRef(false)

  // Made ahead; a failure here is quiet, and shows if it fails again when tapped.
  const prepare = () => void file.prepare().catch(() => undefined)
  useEffect(() => whenQuiet(() => void file.prepare().catch(() => undefined), QUIET_WITHIN_MS), [file])

  async function save(button: HTMLButtonElement) {
    if (busy.current) return
    busy.current = true
    if (file.ready()) setState('idle') // a retry with the file in hand: straight to the share sheet
    try {
      await savePrepared(file, async () => {
        setWidth(button.offsetWidth)
        setState('saving')
        await afterPaint()
      })
      setState('idle')
    } catch {
      setState('failed')
    } finally {
      busy.current = false
    }
  }

  return (
    <>
      <button
        type="button"
        className="ut-btn-s ut-save"
        style={state === 'saving' ? { minWidth: width } : undefined}
        onPointerDown={prepare}
        onFocus={prepare}
        onClick={(e) => void save(e.currentTarget)}
      >
        {state === 'saving' ? 'Saving…' : state === 'failed' ? 'Couldn’t save. Try again.' : p.label}
      </button>
      <span className="ut-sr-only" role="status">{state === 'failed' ? 'Couldn’t save.' : ''}</span>
    </>
  )
}
