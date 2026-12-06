import { useRef, useState, type JSX } from 'react'
import { saveFile } from '../lib/saveFile'

type State = 'idle' | 'saving' | 'failed'

/** Resolves once the browser has painted, so "Saving…" is on the screen before a long stretch of work. */
const afterPaint = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))

/**
 * A button that makes a file on this device and saves it (`saveFile`: the share sheet on a phone,
 * a download on a computer). It says how that goes on itself: "Saving…" while it works, a line to
 * try again if it failed. The file is made once and kept, so a second tap hands it over at once:
 * a phone that would not open its share sheet after a slow first try (the tap had gone stale) opens it then.
 */
export function SaveButton(p: { label: string; make(): Promise<File> }): JSX.Element {
  const [state, setState] = useState<State>('idle')
  // "Saving…" is shorter than the label: the button keeps its width meanwhile, so nothing beside it moves.
  const [width, setWidth] = useState<number>()
  const file = useRef<File | null>(null)
  const busy = useRef(false)

  async function save(button: HTMLButtonElement) {
    if (busy.current) return
    busy.current = true
    setWidth(button.offsetWidth)
    setState('saving')
    try {
      // Nothing is awaited before `saveFile` when the file is made already: the tap must still count for the share sheet.
      if (!file.current) {
        await afterPaint()
        file.current = await p.make()
      }
      await saveFile(file.current)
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
        onClick={(e) => void save(e.currentTarget)}
      >
        {state === 'saving' ? 'Saving…' : state === 'failed' ? 'Couldn’t save. Try again.' : p.label}
      </button>
      <span className="ut-sr-only" role="status">{state === 'failed' ? 'Couldn’t save.' : ''}</span>
    </>
  )
}
