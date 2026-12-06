import { Link } from 'react-router'
import { startFresh } from '../lib/startFresh'
import { Tag } from '../ui/Tag'

/** An unknown address, or a gift link that lost its tail on the way. */
export default function NotFound() {
  return (
    <main className="ut ut-desk">
      <div className="ut-desk-col ut-lost">
        <Tag>
          <Link to="/" className="ut-wordmark">Unwrap Together</Link>
          <h1 className="ut-h-step">There is no gift at this address.</h1>
          <p className="ut-sub">The link may have lost its end on the way. Ask whoever sent it for the link again, or wrap a gift of your own.</p>
          <Link className="ut-btn ut-btn-red" to="/new" onClick={startFresh}>Wrap a gift</Link>
        </Tag>
      </div>
    </main>
  )
}

