import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const backend = process.env.NETLIFY_DEV_URL ?? 'http://localhost:8890'

export default defineConfig({
  plugins: [react()],
  // On Windows `netlify dev` hands every path to the Netlify Server handler, so the UI 404s on its
  // port. Open Vite (5173) instead; it forwards the API and the room socket to the real backend.
  server: {
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/ws': { target: backend, ws: true, changeOrigin: true },
    },
  },
})
