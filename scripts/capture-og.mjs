// Renders public/og.jpg: the landing in headless Chrome (real GPU, a throwaway profile), with the
// controls and the lower rail hidden, captured at 1200x630. Run it against a dev server, e.g.
//   npx vite --port 5199 --bypass-lock
//   node scripts/capture-og.mjs "C:/Program Files/Google/Chrome/Application/chrome.exe" <emptyProfileDir> http://127.0.0.1:5199/ public/og.jpg
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const [chromePath, profile, url, out] = process.argv.slice(2)
const require = createRequire(import.meta.url)
const WebSocket = require('ws')
const PORT = 9339
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(chromePath, [
  '--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--use-angle=d3d11', '--enable-gpu',
  '--ignore-gpu-blocklist', '--hide-scrollbars', '--window-size=1200,630', 'about:blank',
], { stdio: 'ignore' })

try {
  let target
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200)
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
      target = list.find((t) => t.type === 'page')
    } catch { /* not up yet */ }
  }
  if (!target) throw new Error('no page target')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.once('open', r))
  let id = 0
  const pending = new Map()
  ws.on('message', (d) => {
    const m = JSON.parse(d)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
  })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })

  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false })
  await send('Page.enable')
  await send('Page.navigate', { url })
  await sleep(12000)
  const css = `
    .ut-land-copy .ut-stack, .ut-land-copy .ut-foot, .ut-rail, .ut-wordmark nav, .ut-plate2 { display: none !important; }
  `
  const r = await send('Runtime.evaluate', {
    expression: `(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s); return [innerWidth, innerHeight, document.fonts.status].join(' ') })()`,
    returnByValue: true,
  })
  console.log('page', r.result?.result?.value)
  await sleep(2500)
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 } })
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
  console.log('wrote', out)
  ws.close()
} finally {
  chrome.kill()
}
