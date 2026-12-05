import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import type { Mode } from '../../shared/protocol'
import { ApiError, createDemo, type CreatedGift } from '../lib/api'
import { ElfPortrait } from '../ui/ElfPortrait'

const START_TIMEOUT_MS = 20_000

/**
 * One request per mode at a time, shared by every mount: React's StrictMode mounts the page
 * twice in development, and the second mount must pick up the first one's gift, not wrap another.
 */
const inFlight = new Map<Mode, Promise<CreatedGift>>()

function startDemo(mode: Mode): Promise<CreatedGift> {
  let p = inFlight.get(mode)
  if (!p) {
    let timer: ReturnType<typeof setTimeout>
    const slow = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ApiError(0, 'The network is slow — please try again.')), START_TIMEOUT_MS)
    })
    p = Promise.race([createDemo(mode), slow]).finally(() => {
      clearTimeout(timer)
      inFlight.delete(mode)
    })
    inFlight.set(mode, p)
  }
  return p
}

/**
 * The giver key of a demo gift stays on this device, out of the address bar, and away from
 * `ut.giverKey.*`: this laptop is the recipient. The gift page reads it to draw the QR that
 * hands the rope to a phone.
 */
function rememberDemoKey(id: string, key: string): void {
  try { sessionStorage.setItem(`ut.demoKey.${id}`, key) } catch { /* private mode: the demo still plays, without the QR */ }
}

const STYLE = `
.ut-demo{min-height:var(--screen-h);background:var(--seamless);display:flex;flex-direction:column;
  padding:calc(var(--safe-t) + 18px) var(--gutter) calc(var(--safe-b) + 24px)}
.ut-demo-mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:14px}
.ut-demo-no{font-family:var(--mono);font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:var(--graphite)}
.ut-demo-line{font-family:var(--serif);font-weight:300;font-size:30px;line-height:1.08;letter-spacing:-.02em;margin:6px 0 0;max-width:15em}
.ut-demo-hair{position:relative;width:min(240px,60vw);height:1px;background:var(--hair);overflow:hidden;margin-top:6px}
.ut-demo-hair::after{content:"";position:absolute;inset:0;background:var(--ink);transform:translateX(-100%);
  animation:ut-demo-run 1.9s cubic-bezier(.45,.05,.3,1) infinite}
@keyframes ut-demo-run{0%{transform:translateX(-100%)}60%,100%{transform:translateX(100%)}}
.ut-demo-retry{min-height:48px;padding:0 22px;margin-top:8px;border-radius:3px;background:var(--ink);color:var(--paper);
  font:600 15px/1 var(--sans);border:0;cursor:pointer}
.ut-demo-retry:focus-visible{outline:2px solid var(--cinnabar);outline-offset:3px}
.ut-demo-home{font-family:var(--mono);font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;color:var(--onset);
  text-underline-offset:4px;padding:12px}
`

/** `/demo`: wraps a demo gift and walks the visitor into it as the recipient; the elf takes the other end. */
export default function Demo() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const mode: Mode = params.get('mode') === 'box' ? 'box' : 'pinata'
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState<{ attempt: number; text: string } | null>(null)
  const error = failed && failed.attempt === attempt ? failed.text : null

  useEffect(() => {
    let cancelled = false
    startDemo(mode).then(
      (gift) => {
        if (cancelled) return
        rememberDemoKey(gift.id, gift.giverKey)
        navigate(`/g/${gift.id}?demo=1`, { replace: true })
      },
      (e: unknown) => {
        if (cancelled) return
        const text = e instanceof ApiError && e.status === 429
          ? 'Too many demo gifts from this network — try again in a bit.'
          : 'Couldn’t start the demo — try again.'
        setFailed({ attempt, text })
      },
    )
    return () => { cancelled = true }
  }, [mode, attempt, navigate])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  return (
    <main className="ut ut-demo">
      <style>{STYLE}</style>
      <header className="ut-wordmark"><Link to="/" style={{ textDecoration: 'none' }}>Unwrap <em>Together</em></Link></header>
      <div className="ut-demo-mid">
        <ElfPortrait size={96} live={!error} />
        <span className="ut-demo-no">Demo · {mode === 'box' ? 'the box' : 'the piñata'}</span>
        {error ? (
          <>
            <p className="ut-demo-line" role="alert">{error}</p>
            <button type="button" className="ut-demo-retry" onClick={retry}>Try again</button>
            <Link to="/" className="ut-demo-home">Back to the start</Link>
          </>
        ) : (
          <>
            <p className="ut-demo-line" role="status">Wrapping a demo gift…</p>
            <div className="ut-demo-hair" aria-hidden="true" />
          </>
        )}
      </div>
    </main>
  )
}
