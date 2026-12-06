import { Link } from 'react-router'
import { Tag } from '../../ui/Tag'

/**
 * A second tab on the giver's own device: it remembers the giver's key, but another tab already
 * holds the giver's seat. Rather than push that tab out and leave the recipient's seat empty, it
 * asks which side this tab is.
 */
export function GiverElsewhere(p: { to: string; onRecipient: () => void; onGiver: () => void }) {
  return (
    <main className="ut ut-desk">
      <div className="ut-desk-col ut-lost">
        <Tag>
          <Link to="/" className="ut-wordmark">Unwrap Together</Link>
          <h1 className="ut-h-step">This gift is already open in another tab.</h1>
          <p className="ut-sub">
            You wrapped it, so that tab is the giver. To try both sides on one device, open {p.to}’s side here.
            {' '}{p.to} only needs the link, on their own phone.
          </p>
          <div className="ut-stack">
            <button type="button" className="ut-btn ut-btn-red" onClick={p.onRecipient}>Open {p.to}’s side</button>
            <button type="button" className="ut-btn-s" onClick={p.onGiver}>Make this tab the giver</button>
          </div>
        </Tag>
      </div>
    </main>
  )
}
