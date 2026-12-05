import QRCode from 'qrcode'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { PinataArt, SetArtDefs } from '../ui/SetArt'
import { LandingHero } from './LandingHero'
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
    <svg viewBox={`-1 -1 ${path.size + 2} ${path.size + 2}`} fill="#1C1A17" role="img" aria-label="QR code that opens the demo on your phone">
      <path d={path.d} />
    </svg>
  )
}

export default function Landing() {
  return (
    <main className="ut ut-land">
      <SetArtDefs />

      <div className="ut-land-screen">
        <LandingHero />

        <Link className="ut-plate2" to="/demo" aria-label="Try the piñata demo">
          <div className="ut-pic ut-set-eve"><PinataArt viewBox="15 20 360 460" slice sway /></div>
          <p className="ut-mono">Plate II · Or break a posada star</p>
        </Link>

        <div className="ut-land-first">
          <header className="ut-wordmark">
            <span>Unwrap <em>Together</em></span>
            <nav>
              <a href="#how">How it works</a>
              <a className="ut-d-only" href="#server">Under the hood</a>
              <Link className="ut-d-only ut-cta" to="/new" onClick={startFresh}>Wrap a gift</Link>
            </nav>
          </header>

          <div className="ut-land-copy">
            <h1 className="ut-h-land">Some gifts take <em>two</em> to&nbsp;open.</h1>
            <p className="ut-lede">
              Send a photo and a few words by link. Then open it together, live
              <span className="ut-m-only">, from wherever you both are.</span>
              <span className="ut-d-only">: you both pull the ribbon, they tear the paper, you watch every rip from another city.</span>
            </p>
            <div className="ut-grow" />
            <div className="ut-plate-cap ut-mono"><span>Plate I · A gift, unopened</span><span>Bone &amp; cinnabar</span></div>
            <div className="ut-stack">
              <Link className="ut-btn ut-btn-ink" to="/demo">
                <span>Try it now<small><span className="ut-m-only">2 minutes · we lend you a partner</span><span className="ut-d-only">2 minutes · no account</span></small></span><span className="ut-arrow">→</span>
              </Link>
              <Link className="ut-btn ut-btn-line" to="/new" onClick={startFresh}><span>Wrap a gift</span><span className="ut-arrow">→</span></Link>
            </div>
            <div className="ut-foot ut-mono">
              <Link className="ut-textlink" to="/demo?mode=box"><span>or try the Box →</span></Link>
              <span>Free · No account</span>
            </div>
          </div>
        </div>

        <section className="ut-rail" id="server" aria-labelledby="server-h">
          <h5 id="server-h">How Netlify Server powers this</h5>
          <div><b><i>01</i>One room per gift</b>A live WebSocket room holds both of you, the phase and every tear, so you see the same paper.</div>
          <div><b><i>02</i>The server makes the calls</b>It seats the two of you, releases the ribbon, rules on every piñata hit and seeds the burst so both screens match.</div>
          <div><b><i>03</i>Faces pass through</b>Camera flipbooks are relayed live, a few frames a second, and never stored.</div>
          <div className="ut-qr">
            <DemoQr />
            <span><b>Alone? We’ll lend you an elf.</b>A stand-in holds the other end. Scan to try it on your phone.</span>
          </div>
        </section>
      </div>

      <section className="ut-how" id="how" aria-labelledby="how-h">
        <h2 id="how-h">How it <em>works</em></h2>
        <span className="ut-mono">Three steps · two people</span>
        <ol>
          <li><b><i>01</i>Wrap</b>A photo, a few words in your own hand, and a choice: a box tied with ribbon, or a posada star on a rope.</li>
          <li><b><i>02</i>Send</b>You get two links. A gift tag for them, a key card for you. No accounts, nothing to install.</li>
          <li><b><i>03</i>Open together</b>It only opens when you are both there. Pull the ribbon as one, or hold the rope while they swing.</li>
        </ol>
        <div className="ut-stack">
          <Link className="ut-btn ut-btn-ink" to="/new" onClick={startFresh}><span>Wrap a gift</span><span className="ut-arrow">→</span></Link>
        </div>
      </section>

      <footer className="ut-colophon ut-mono">
        <span>Unwrap Together · Made for Netlify Unwrapped 2026</span>
        <span>Live on Netlify Server</span>
      </footer>
    </main>
  )
}
