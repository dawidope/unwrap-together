# Unwrap Together

**Wrap a photo and a note as a box or a Christmas piñata, send a link, and open it together live, from anywhere.**

[Live site](https://unwrap-together.netlify.app) · [Try it alone (piñata)](https://unwrap-together.netlify.app/demo) · [Try it alone (box)](https://unwrap-together.netlify.app/demo?mode=box)

[![The piñata bursting, live on two phones](media/preview.gif)](media/unwrap-together-film.mp4)

▶ **[Watch the 34-second film](media/unwrap-together-film.mp4)** (MP4, with music)

| Swing | The burst, in slow motion | The polaroid develops | Or a box: pull together |
|---|---|---|---|
| ![Sophie swings at the star while Daniel holds the rope](media/screens/pinata_recipient_swinging.jpg) | ![The star bursts in slow motion](media/screens/pinata_recipient_burst_slowmo.jpg) | ![The photo develops as a polaroid with the note](media/screens/pinata_recipient_polaroid.jpg) | ![Both pull the ribbon of the box](media/screens/box_recipient_ribbon.jpg) |

Built for **[Netlify Unwrapped](https://www.netlify.com/unwrapped/)**, Netlify's December 2026 hackathon (Week 1 track, theme: *Gifting*, featured primitive: *Netlify Server*).

## What it is

You wrap a photo and a note as a paper-wrapped box or a seven-point Christmas piñata, then send a link. The other person opens it with you, live, even from another city, with a video and voice call running underneath.

- **The box:** you both pull the ribbon at once until it lets go, then the recipient peels the paper away.
- **The piñata:** the giver holds the rope while the recipient swings. Every hit cracks the star until it bursts in slow motion.

Either way the photo develops as a polaroid with your note. The recipient's reaction clip is recorded on their own device and goes nowhere unless they choose to send it.

No accounts, no login, free.

## Try it in 2 minutes

1. Open [/demo](https://unwrap-together.netlify.app/demo). You are the recipient, and an elf holds the rope.
2. Swipe across the star to swing. It takes about ten good hits; the last one bursts it in slow motion.
3. The photo develops as a polaroid with the note.
4. Optional: scan the QR code on the page with a phone to take the rope over from the elf.
5. Try [/demo?mode=box](https://unwrap-together.netlify.app/demo?mode=box): drag your end of the ribbon until it releases, then peel the paper.

## How it works

A Vite + React single-page app on Netlify's CDN, and one Netlify Server backend (`netlify/server/index.ts`) that owns `/api/*` and the `/ws` WebSocket.

- **One room per gift.** A WebSocket room holds both people's live state. The server is the referee: it assigns the seats, decides when the ribbon lets go, counts every piñata hit and its damage, and picks the shared burst seed, so both screens see the same explosion.
- **The call.** Video and voice go peer to peer over WebRTC; the server only relays the call setup (signalling), and only between the two seats. When the two devices can't connect directly, the picture (a ~10 fps camera flipbook) and the voice (16 kHz) go through the server instead. Video and voice are never stored.
- **Survives restarts.** Rooms live in the server's memory, so it runs as a single instance (`scale.max = 1`). Room snapshots go to Netlify Blobs as the opening moves and before a shutdown, so an opening resumes in the same phase after a restart or scale-to-zero.
- **The elf.** In the demo, a server-side bot holds the giver's end, so you can play alone. A phone that opens the QR link takes the seat over.
- **Staying alive.** The server pings every 25 s and frees a dead seat, so the room pauses (or the elf returns). The client reconnects with backoff, and at once on a restart notice.
- **Limits.** Per IP and hour: 20 gifts and, counted apart, 120 demo gifts. Signalling, flipbook frames and voice chunks are size-capped and rate-limited per client.

Privacy note: as in any video call, a direct peer-to-peer call shows each side's network address to the other.

### The posadas note

The seven-point star piñata is a Mexican Christmas tradition of *las posadas* (16 to 24 December). Its seven points are traditionally said to stand for the seven deadly sins, breaking it blindfolded for faith overcoming temptation, and the falling sweets for blessings. Unwrap Together turns that shared moment into something two people can do apart.

## Built with

Vite, React 19, three.js with React Three Fiber, Zustand, Web Audio, WebRTC, Netlify Server, Netlify Blobs.

All 3D, all sounds (synthesised with Web Audio, no audio files) and the demo photo were made for this project. Fonts come from Google Fonts (SIL OFL). See [CREDITS.md](CREDITS.md).

## Project layout

```
src/        the app: pages, 3D scene, UI, camera/voice/reaction, sound
server/     rooms, the elf bot, gift API, rate limits, Blobs storage
shared/     protocol, game rules and seeded RNG used by both sides
netlify/    the Netlify Server entry point
scripts/    smoke test, HTTPS LAN dev server, social image capture
```

## Run locally

Needs Node 24 and the [Netlify CLI](https://docs.netlify.com/cli/get-started/).

```
npm i
netlify dev --port 8890      # Vite + Netlify Server + local Blobs sandbox
```

Then open **http://localhost:5173** (Vite). `vite.config.ts` proxies `/api` and `/ws` to `NETLIFY_DEV_URL` (default `http://localhost:8890`), so the page talks to the real API and rooms. On Windows, `netlify dev` sends every path on 8890 to the server handler, so use 5173 for the UI.

### On your phone (camera and mic)

WebRTC needs a secure context, so plain `http://192.168.x.x` can't use the camera or microphone. Run the backend and the HTTPS LAN server:

```
netlify dev --port 8890
npm run dev:lan               # Vite over HTTPS (self-signed) on 0.0.0.0:5190
```

Open `https://<your LAN IP>:5190` on the phone (same Wi-Fi) and accept the certificate warning once.

## Tests

```
npm test                                             # unit tests (Vitest)
BASE=http://localhost:8890 node scripts/smoke.mjs    # health, demo gift, WebSocket welcome, demo photo
```

Every smoke run creates a demo gift, so don't loop it against the live site.

Server code runs un-bundled under Node type stripping in `netlify dev`: relative imports in `server/`, `shared/` and `netlify/` need `.ts` extensions, and TS parameter properties and enums are off (`erasableSyntaxOnly`).

## License

[MIT](LICENSE)
