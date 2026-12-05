import { SoundBoard } from '../audio/SoundBoard'
import Lab from './Lab'

/** The lab with the sound board (every effect, and the mute switch) pinned to its top edge. */
export default function LabPage() {
  return (
    <>
      <Lab />
      <div style={{ position: 'fixed', left: 0, right: 0, top: 0, zIndex: 20, padding: '8px 12px 8px 96px', font: '12px/1.4 "DM Mono", monospace' }}>
        <SoundBoard />
      </div>
    </>
  )
}
