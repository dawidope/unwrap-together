// Starts Vite over HTTPS on the LAN (self-signed cert) so phones get a secure context for camera + mic.
import { spawn } from 'node:child_process'

const child = spawn(
  'npx',
  ['vite', '--host', '0.0.0.0', '--port', '5190', '--strictPort', '--bypass-lock', ...process.argv.slice(2)],
  { stdio: 'inherit', shell: true, env: { ...process.env, LAN_HTTPS: '1' } },
)
child.on('exit', (code) => process.exit(code ?? 0))
