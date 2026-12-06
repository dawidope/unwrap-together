import { useState } from 'react'
import { sfx, type Sfx } from './sfx'

const NAMES: Sfx[] = ['rustle', 'rip', 'zip', 'whack', 'crack', 'splinter', 'whoosh', 'inhale', 'burst', 'shimmer', 'chime', 'thump', 'join', 'bells', 'reveal']

export function SoundBoard() {
  const [muted, setMuted] = useState(sfx.muted())
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {NAMES.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => {
            sfx.unlock()
            sfx.play(n)
          }}
        >
          {n}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          sfx.setMuted(!muted)
          setMuted(!muted)
        }}
      >
        {muted ? 'unmute' : 'mute'}
      </button>
    </div>
  )
}
