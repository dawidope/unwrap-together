import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { setTimeScaleSource, sfx } from './audio/sfx'
import Create from './pages/Create'
import Landing from './pages/Landing'
import NotFound from './pages/NotFound'
import { timeScale } from './scene/slowmo'
import './ui/theme.css'

// Everything that draws in 3D arrives after the first paint of the page that asked for it.
const Demo = lazy(() => import('./pages/Demo'))
const GiftPage = lazy(() => import('./pages/GiftPage'))
const LabPage = lazy(() => import('./pages/LabPage'))

// Sounds stretch with the slow motion of the scene.
setTimeScaleSource(() => timeScale.value)

/** Events that may count as the user's go-ahead for sound. For a finger it is the lift, not the touch. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const

/**
 * Browsers keep audio shut until a user gesture. Every candidate gesture tries to open it, and
 * the listeners stay until the context is really running.
 */
function useAudioUnlock() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => GESTURES.forEach((g) => window.removeEventListener(g, unlock, true))
    const unlock = () => {
      sfx.unlock()
      // resume() settles a moment later; look again then.
      clearTimeout(timer)
      timer = setTimeout(() => sfx.running() && stop(), 300)
      if (sfx.running()) stop()
    }
    GESTURES.forEach((g) => window.addEventListener(g, unlock, true))
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [])
}

/** The page colour while a lazy route is on its way: the seamless paper, nothing else. */
function Loading() {
  return <div className="ut ut-loading" aria-busy="true" />
}

export default function App() {
  useAudioUnlock()
  return (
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
  )
}
