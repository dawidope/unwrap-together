import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { setTimeScaleSource, sfx } from './audio/sfx'
import Create from './pages/Create'
import Landing from './pages/Landing'
import NotFound from './pages/NotFound'
import { reloadOnce } from './lib/recover'
import { timeScale } from './scene/slowmo'
import { AppError } from './ui/AppError'
import './ui/theme.css'

// Everything that draws in 3D arrives after the first paint of the page that asked for it.
const Demo = lazy(() => import('./pages/Demo'))
const GiftPage = lazy(() => import('./pages/GiftPage'))
const LabPage = lazy(() => import('./pages/LabPage'))

// A lazy page whose chunk is gone after a redeploy: fetch the new app instead of failing. If the page
// was only just reloaded for this, let the import fail and the error page say so.
window.addEventListener('vite:preloadError', (e) => {
  if (reloadOnce()) e.preventDefault()
})

// Sounds stretch with the slow motion of the scene.
setTimeScaleSource(() => timeScale.value)

/** Events that may count as the user's go-ahead for sound. For a finger it is the lift, not the touch. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const

/**
 * Browsers keep audio shut until a user gesture. Every candidate gesture tries to open it, and the
 * listeners stay while the context is not running: until it first opens, and again whenever the
 * system shuts it (a phone in the background) and coming back to the page did not open it.
 */
function useAudioUnlock() {
  useEffect(() => {
    let listening = false
    const unlock = () => sfx.unlock()
    const listen = (on: boolean) => {
      if (on === listening) return
      listening = on
      GESTURES.forEach((g) => (on ? window.addEventListener(g, unlock, true) : window.removeEventListener(g, unlock, true)))
    }
    const sync = () => listen(!sfx.running())
    sync()
    const off = sfx.subscribe(sync)
    return () => {
      off()
      listen(false)
    }
  }, [])
}

/** The page colour while a lazy route is on its way: the seamless paper, nothing else. */
function Loading() {
  return <div className="ut ut-loading" aria-busy="true" />
}

/**
 * Development only, with `?badge=1`: a stand-in for the "Powered by Netlify" pill that production
 * pins to the bottom right corner of every page (about 175 x 38 px, 18 px in), to check that nothing
 * to tap or read ends up under it.
 */
function BadgeStandIn() {
  if (!import.meta.env.DEV || !new URLSearchParams(location.search).has('badge')) return null
  return (
    <div aria-hidden="true" style={{ position: 'fixed', right: 18, bottom: 18, width: 175, height: 38, zIndex: 2147483647, borderRadius: 19, background: '#fff', color: '#111', font: '600 12px/38px sans-serif', textAlign: 'center', boxShadow: '0 2px 8px rgba(0,0,0,.4)' }}>
      Powered by Netlify
    </div>
  )
}

export default function App() {
  useAudioUnlock()
  return (
    <AppError>
      <BadgeStandIn />
      <BrowserRouter>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/new" element={<Create />} />
            <Route path="/demo" element={<Demo />} />
            <Route path="/g/:id" element={<GiftPage />} />
            <Route path="/lab" element={<LabPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AppError>
  )
}
