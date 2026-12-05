export type Sfx = 'rustle' | 'rip' | 'zip' | 'whack' | 'crack' | 'whoosh' | 'burst' | 'chime' | 'thump' | 'join'

// No-op stub; a later task replaces the body with Web Audio.
let isMuted = false

export const sfx = {
  unlock(): void {},
  play(_name: Sfx, _o?: { gain?: number; rate?: number }): void {},
  loop(_name: 'rustle', _on: boolean): void {},
  setMuted(m: boolean): void {
    isMuted = m
  },
  muted(): boolean {
    return isMuted
  },
}
