import type { JSX } from 'react'
import { PresenceLine } from '../../ui/PresenceLine'
import { LiveElf } from './LiveElf'
import { useLive } from './liveStore'

/**
 * The line between the two of them, fed from the live store: camera frames a
 * few times a second, and while the ribbon is on, each one's grip. It is the
 * only thing that renders when those change.
 */
export function Presence(p: {
  you: { name: string; role: 'giver' | 'recipient' }
  partner: { name: string; role: 'giver' | 'recipient'; online: boolean; isElf: boolean }
  /** The line is the grip gauge right now. */
  gauge: boolean
}): JSX.Element {
  const mine = useLive((s) => s.mine)
  const theirs = useLive((s) => s.theirs)
  const grip = useLive((s) => s.pull)
  return (
    <PresenceLine
      you={{ name: p.you.name, frame: mine }}
      partner={{ name: p.partner.name, online: p.partner.online, frame: theirs, isElf: p.partner.isElf, portrait: p.partner.isElf ? <LiveElf size={52} /> : undefined }}
      tension={p.gauge ? { you: grip[p.you.role], partner: grip[p.partner.role] } : undefined}
    />
  )
}
