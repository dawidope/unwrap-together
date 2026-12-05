import { useState, type JSX, type ReactNode } from 'react'
import { FaceWindow, MicButton } from '../../ui/FaceWindow'
import { PresenceLine, selfName } from '../../ui/PresenceLine'
import { LiveElf } from './LiveElf'
import { useLive } from './liveStore'
import type { Call } from './useCall'

/**
 * The line between the two of them, fed from the live store: the faces of the call, the flipbook
 * frames when the call cannot go device to device, and while the ribbon is on, each one's grip.
 * It is the only thing that renders when those change.
 */
export function Presence(p: {
  you: { name: string; role: 'giver' | 'recipient' }
  partner: { name: string; role: 'giver' | 'recipient'; online: boolean; isElf: boolean }
  /** The line is the grip gauge right now. */
  gauge: boolean
  /** This side of the call; absent where there is no call (a revisit). */
  call?: Pick<Call, 'hasMic' | 'micOn' | 'toggleMic' | 'unlockAudio'>
}): JSX.Element {
  const grip = useLive((s) => s.pull)
  const local = useLive((s) => s.local)
  const remote = useLive((s) => s.remote)
  const theirs = useLive((s) => s.theirs)
  const link = useLive((s) => s.link)
  const voice = useLive((s) => s.voice)
  const deaf = useLive((s) => s.deaf)
  const [big, setBig] = useState<'you' | 'them' | null>(null)

  const { you, partner, call } = p
  const person = partner.online && !partner.isElf
  const elf = partner.isElf && partner.online
  const mine = local && local.getVideoTracks().length > 0 ? local : undefined
  const theirVideo = person ? remote : undefined
  const theirFrame = person && !theirVideo ? theirs : undefined
  const tension = p.gauge ? { you: grip[you.role], partner: grip[partner.role] } : undefined
  const portrait = (size: number) => (elf ? <LiveElf size={size} /> : undefined)

  // No camera on either end: the line as it always was, two initials.
  if (!local && !theirVideo && !theirFrame) {
    return <PresenceLine you={{ name: you.name }} partner={{ ...partner, portrait: portrait(52) }} tension={tension} />
  }

  const micOff = !!call?.hasMic && !call.micOn
  const flip = (side: 'you' | 'them') => setBig((b) => (b === side ? null : side))
  let note: ReactNode = null
  if (deaf && voice && call) {
    note = <button type="button" className="ut-hear" onClick={call.unlockAudio}>Tap to hear {partner.name}</button>
  } else if (link === 'fallback' && person) {
    note = 'Voice unavailable on this network'
  } else if (link === 'connecting' && person && local) {
    note = `Calling ${partner.name}…`
  }

  return (
    <PresenceLine
      you={{
        name: you.name,
        face: (
          <FaceWindow
            side="you"
            name={you.name}
            stream={mine}
            mirrored
            live={!!mine}
            caption={micOff ? `${selfName(you.name)} · mic off` : selfName(you.name)}
            big={big === 'you'}
            onBig={() => flip('you')}
            tool={call?.hasMic && <MicButton on={call.micOn} onToggle={call.toggleMic} />}
          />
        ),
      }}
      partner={{
        ...partner,
        face: (
          <FaceWindow
            side="them"
            name={partner.name}
            stream={theirVideo}
            frame={theirFrame}
            portrait={portrait(96)}
            away={!partner.online}
            live={!!(theirVideo || theirFrame)}
            caption={`${partner.name}${!partner.online ? ' · not here yet' : elf ? ' · stand-in' : theirVideo || theirFrame ? ' · live' : ''}`}
            big={big === 'them'}
            onBig={() => flip('them')}
          />
        ),
      }}
      tension={tension}
      note={note}
    />
  )
}
