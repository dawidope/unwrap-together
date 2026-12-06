# Unwrap Together

Vite + React SPA on the CDN, plus a Netlify Server backend (`netlify/server/index.ts`) that owns `/api/*` and `/ws` (WebSocket rooms, Netlify Blobs storage).

Rooms live in the server's memory, so the server runs as one instance (`config.scale.max = 1`); snapshots go to Blobs as the opening moves and before a shutdown.

Site: https://unwrap-together.netlify.app (site id `6a15b22e-7907-4435-be56-e9264772630b`)

## Run locally

```
npm i
netlify dev --port 8890      # Vite + Netlify Server + local Blobs sandbox
```

Then open **http://localhost:5173** (Vite), not 8890. On Windows `netlify dev` sends every path to the Netlify Server handler, so the UI 404s on 8890. `vite.config.ts` proxies `/api` and `/ws` to `NETLIFY_DEV_URL` (default `http://localhost:8890`), so the page on 5173 talks to the real API and rooms.

Port 8888 (the default) is taken by Docker/WSL on the dev machine, hence `--port 8890`. `netlify.toml` has a `[dev]` block that starts Vite on 5173.

### Test on your phone (camera + mic)

WebRTC needs a secure context, so plain `http://192.168.x.x` cannot use the camera or microphone. Run the backend and the HTTPS LAN server:

```
netlify dev --port 8890
npm run dev:lan               # Vite over HTTPS (self-signed) on 0.0.0.0:5190
```

Open `https://<your LAN IP>:5190` on the phone (same Wi-Fi) and accept the certificate warning once (Advanced, then Proceed). `/api` and `/ws` are proxied to the backend as on 5173.

## Test

```
npx vitest run
BASE=http://localhost:8890 node scripts/smoke.mjs   # health, demo gift, WebSocket welcome, demo photo
BASE=http://localhost:5173 node scripts/smoke.mjs   # the same through the Vite proxy
BASE=https://unwrap-together.netlify.app node scripts/smoke.mjs
```

Rate limits, per IP and per hour: 20 gifts (`POST /api/gifts`) and, counted apart, 120 demo gifts (`POST /api/demo`). Every smoke run makes a demo gift; do not loop it.

Server code runs un-bundled under Node type stripping in `netlify dev`: relative imports in `server/`, `shared/`, `netlify/` need `.ts` extensions and no TS parameter properties/enums (`erasableSyntaxOnly` enforces this).

## Deploy (credit budget)

- Production only via `netlify deploy --build --prod`. Each costs 15 credits of a 300/month team budget: max 8 for the hackathon.
- Never connect Git / continuous deployment. No `netlify init`.
- Drafts (`netlify deploy --build`, no `--prod`) are for testing fixes.

**Production deploys used: 4 (last 2026-12-06)**

## Phone testing

`netlify dev --live` exists in CLI 27 (`-l, --live [subdomain]`, public HTTPS tunnel). Use that for phone testing; fall back to a draft deploy (`netlify deploy --build`) if the tunnel misbehaves.
