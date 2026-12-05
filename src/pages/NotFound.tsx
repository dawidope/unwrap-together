import { Link } from 'react-router'
import { startFresh } from '../lib/startFresh'

/** An unknown address, or a gift link that lost its tail on the way. */
export default function NotFound() {
  return (
    <main className="ut ut-desk">
      <div className="ut-desk-col ut-lost">
        <header className="ut-wordmark"><Link to="/" className="ut-lost-home">Unwrap <em>Together</em></Link></header>
        <div className="ut-grow" />
        <span className="ut-mono">Nothing on the set</span>
        <h1 className="ut-h-step">This gift doesn’t exist (or the link is incomplete).</h1>
        <p className="ut-sub">Ask whoever sent it for the link again. Or wrap one of your own.</p>
        <div className="ut-grow" />
        <Link className="ut-btn ut-btn-ink" to="/new" onClick={startFresh}><span>Wrap a gift</span><span className="ut-arrow">→</span></Link>
      </div>
    </main>
  )
}

