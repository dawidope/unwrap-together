import QRCode from 'qrcode'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { SetArtDefs } from '../ui/SetArt'
import { Tag } from '../ui/Tag'
import { LandingHero } from './LandingHero'
import { LandingTwine } from './LandingTwine'
import { startFresh } from '../lib/startFresh'

/** A real QR for the demo, so a judge at a desk can take the other end on their phone. */
function DemoQr() {
  const path = useMemo(() => {
    const { modules } = QRCode.create(`${location.origin}/demo`, { errorCorrectionLevel: 'M' })
    let d = ''
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++) if (modules.get(x, y)) d += `M${x} ${y}h1v1h-1z`
    return { d, size: modules.size }
  }, [])
  return (
    <svg viewBox={`-2 -2 ${path.size + 4} ${path.size + 4}`} role="img" aria-label="QR code that opens the demo on your phone" shapeRendering="crispEdges">
      <rect x="-2" y="-2" width={path.size + 4} height={path.size + 4} fill="#FBF6EC" />
      <path d={path.d} fill="#1E1B18" />
    </svg>
  )
}

export default function Landing() {
  return (
    <main className="ut ut-land">
      <SetArtDefs />

      <div className="ut-land-screen">
        <LandingHero />
        <div className="ut-print" aria-hidden="true" />
        <LandingTwine />

        <nav className="ut-land-nav" aria-label="On this page">
          <a href="#how">How it works</a>
          <a className="ut-d-only" href="#server">Under the hood</a>
        </nav>

        <Tag className="ut-land-tag">
          <span className="ut-wordmark">Unwrap Together</span>
          <h1 className="ut-h-land">Some gifts take two to open.</h1>
          <p className="ut-lede">
            Send a photo and a few words by link. Then open it together, live
            <span className="ut-d-only">, from two different cities: you both pull the ribbon, or one of you holds the rope while the other swings</span>.
          </p>
          <hr className="ut-rule" />
          <div className="ut-land-row">
            <Link className="ut-btn ut-btn-red" to="/demo">
              Try it now<small>Two minutes. An elf takes the other end.</small>
            </Link>
            <Link className="ut-btn ut-btn-line" to="/new" onClick={startFresh}>
              Wrap a gift<small>Free, no account.</small>
            </Link>
          </div>
          <div className="ut-land-also">
            <Link className="ut-textlink" to="/demo?mode=box">Try the box instead</Link>
          </div>
        </Tag>
      </div>

      <section className="ut-how" id="how" aria-labelledby="how-h">
        <h2 id="how-h">How it works</h2>
        <ol className="ut-steps">
          <li><span className="ut-step-n" aria-hidden="true">1</span><h3>Wrap</h3>Add a photo and a few words in your own hand. Choose how it opens: a box tied with ribbon, or a posada star on a rope.</li>
          <li><span className="ut-step-n" aria-hidden="true">2</span><h3>Send</h3>You get two links: a tag for them and a key tag for you. There are no accounts and nothing to install.</li>
          <li><span className="ut-step-n" aria-hidden="true">3</span><h3>Open together</h3>It only opens when you are both there. Pull the ribbon at the same time, or hold the rope while they swing.</li>
        </ol>
        <Link className="ut-btn ut-btn-red" to="/new" onClick={startFresh}>Wrap a gift</Link>
      </section>

      <section className="ut-server" id="server" aria-labelledby="server-h">
        <Tag>
          <h2 id="server-h">How Netlify Server powers this</h2>
          <div className="ut-facts">
            <div><h3>One room per gift</h3><p>A live WebSocket room holds both of you, the phase and every tear, so you see the same paper.</p></div>
            <div><h3>The server makes the calls</h3><p>It seats the two of you, releases the ribbon, counts every hit and its damage, and seeds the burst so both screens match.</p></div>
            <div><h3>It connects your faces</h3><p>The room passes the handshake for live video and voice, which then run device to device. If your networks block a direct call, the room relays your voices and about ten frames a second instead. The call is never stored.</p></div>
          </div>
          <div className="ut-qr">
            <DemoQr />
            <span><b>Alone? We’ll lend you an elf.</b>A stand-in on the server holds the other end. Scan to try it on your phone.</span>
          </div>
        </Tag>
      </section>

      <footer className="ut-colophon">
        <span>Unwrap Together, made for Netlify Unwrapped 2026</span>
        <span>Live on Netlify Server</span>
      </footer>
    </main>
  )
}
