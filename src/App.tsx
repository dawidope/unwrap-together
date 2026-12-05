import { BrowserRouter, Route, Routes } from 'react-router'
import Create from './pages/Create'
import Demo from './pages/Demo'
import GiftPage from './pages/GiftPage'
import Lab from './pages/Lab'
import Landing from './pages/Landing'
import NotFound from './pages/NotFound'
import './ui/theme.css'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/new" element={<Create />} />
        <Route path="/demo" element={<Demo />} />
        <Route path="/g/:id" element={<GiftPage />} />
        <Route path="/lab" element={<Lab />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  )
}
