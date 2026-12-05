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

/** Browsers keep audio shut until the first touch; the first one anywhere opens it, once. */
function useAudioUnlock() {
  useEffect(() => {
    const unlock = () => sfx.unlock()
    window.addEventListener('pointerdown', unlock, { once: true, capture: true })
    return () => window.removeEventListener('pointerdown', unlock, { capture: true })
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
