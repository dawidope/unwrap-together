import { useEffect, useState, type JSX } from 'react'
import { debugHold } from '../../camera/debug'

/** One second's look at the call: what this device sends, what arrives, and what the voice player does. */
async function snapshot(): Promise<string[]> {
  const h = debugHold()
  if (!h) return []
  const out = [navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 120)]
  const local = h.local
  out.push(`local: ${local ? local.getTracks().map((t) => `${t.kind}${t.enabled ? '' : ' DISABLED'} ${t.readyState}${t.muted ? ' muted' : ''} "${t.label.slice(0, 24)}"`).join(' | ') : 'none'}`)
  const pcs = h.pcs.filter((pc) => pc.connectionState !== 'closed')
  if (pcs.length === 0) out.push('peer: none')
  for (const pc of pcs) {
    out.push(`peer: ${pc.connectionState}/${pc.iceConnectionState} sig ${pc.signalingState}`)
    for (const t of pc.getTransceivers()) {
      const r = t.receiver.track
      out.push(`  ${r.kind}: dir ${t.direction}/${t.currentDirection ?? '-'} send ${t.sender.track ? (t.sender.track.enabled ? 'on' : 'DISABLED') : 'none'} recv ${r.readyState}${r.muted ? ' muted' : ''}`)
    }
    const stats = await pc.getStats()
    const byId = new Map<string, Record<string, unknown>>()
    stats.forEach((v: Record<string, unknown>) => byId.set(v.id as string, v))
    stats.forEach((v: Record<string, unknown>) => {
      if (v.type === 'outbound-rtp' && v.kind === 'audio') out.push(`  audio out: ${v.packetsSent} pkts`)
      if (v.type === 'media-source' && v.kind === 'audio') out.push(`  mic level: ${Number(v.audioLevel ?? 0).toFixed(3)}`)
      if (v.type === 'inbound-rtp' && v.kind === 'audio') out.push(`  audio in: ${v.packetsReceived} pkts, level ${Number(v.audioLevel ?? 0).toFixed(3)}, energy ${Number(v.totalAudioEnergy ?? 0).toFixed(2)}`)
      if (v.type === 'inbound-rtp' && v.kind === 'video') out.push(`  video in: ${v.framesDecoded} frames`)
      if (v.type === 'candidate-pair' && v.nominated && v.state === 'succeeded') {
        const l = byId.get(v.localCandidateId as string)
        const rm = byId.get(v.remoteCandidateId as string)
        out.push(`  route: ${l?.candidateType}/${l?.protocol} -> ${rm?.candidateType}`)
      }
    })
  }
  // The voice through the room (on the flipbook): what goes out and comes in a second, what waits to play.
  const r = h.relay?.stats()
  if (!r) out.push('relay voice: off')
  else {
    const state = r.up ? 'RUNNING' : r.failed ? 'FAILED' : 'starting'
    out.push(`relay voice: ${state}, ctx ${r.context}${r.sending ? ', sending' : ', not sending'}`)
    out.push(`  chunks: sent ${r.sentPerSec}/s, received ${r.receivedPerSec}/s${r.skipped ? `, skipped ${r.skipped} (socket backed up)` : ''}`)
    out.push(`  buffer: ${Math.round(r.bufferedMs)} ms${r.playing ? ' playing' : ' filling'}, underruns ${r.underruns}, overflows ${r.overflows}`)
    out.push(`  level in ${r.level.toFixed(3)}, mic out ${r.micLevel.toFixed(3)}, duck ${r.duckDb.toFixed(1)} dB`)
  }
  const a = h.voice
  if (!a) out.push('voice player: none')
  else {
    const tracks = (a.srcObject as MediaStream | null)?.getTracks().map((t) => `${t.kind} ${t.readyState}${t.muted ? ' muted' : ''}`).join(', ') ?? 'no stream'
    out.push(`voice player: ${a.paused ? 'PAUSED' : 'playing'}${a.muted ? ' MUTED' : ''} vol ${a.volume} ready ${a.readyState}${a.error ? ` error ${a.error.code}` : ''} [${tracks}]`)
  }
  return out
}

/** `?debug`: a small panel over the gift page, for finding where a call's voice gets lost on real devices. */
export function CallDebug(): JSX.Element | null {
  const [lines, setLines] = useState<string[]>([])
  const [played, setPlayed] = useState('')
  useEffect(() => {
    let on = true
    const tick = () => void snapshot().then((l) => on && setLines(l))
    tick()
    const t = setInterval(tick, 1000)
    return () => {
      on = false
      clearInterval(t)
    }
  }, [])
  if (!debugHold()) return null
  return (
    <div style={{ position: 'fixed', left: 6, top: 64, zIndex: 9999, maxWidth: 'min(96vw, 560px)', background: 'rgba(0,0,0,.78)', color: '#bff', font: '11px/1.35 monospace', padding: 8, borderRadius: 6, whiteSpace: 'pre-wrap', pointerEvents: 'auto' }}>
      {lines.join('\n')}
      <div style={{ marginTop: 6 }}>
        <button
          type="button"
          style={{ font: 'inherit', padding: '6px 10px' }}
          onClick={() => {
            debugHold()?.relay?.resume()
            const a = debugHold()?.voice
            if (!a) return setPlayed('no player')
            a.play().then(() => setPlayed('play ok'), (e: unknown) => setPlayed(`play failed: ${e instanceof Error ? e.name : String(e)}`))
          }}
        >
          Play voice
        </button>{' '}
        {played}
      </div>
    </div>
  )
}
