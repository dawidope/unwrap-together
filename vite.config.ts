import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const backend = process.env.NETLIFY_DEV_URL ?? 'http://localhost:8890'
// `npm run dev:lan` sets LAN_HTTPS=1: self-signed HTTPS so a phone on the Wi-Fi gets a secure context (getUserMedia).
const lanHttps = process.env.LAN_HTTPS === '1'

export default defineConfig({
  plugins: [react(), ...(lanHttps ? [basicSsl()] : [])],
  // On Windows `netlify dev` hands every path to the Netlify Server handler, so the UI 404s on its
  // port. Open Vite (5173) instead; it forwards the API and the room socket to the real backend.
  server: {
    proxy: {
      '/api': { target: backend, changeOrigin: true, secure: false },
      '/ws': { target: backend, ws: true, changeOrigin: true, secure: false },
    },
  },
})
