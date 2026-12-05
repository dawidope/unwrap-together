import { FRAME_ROLE_BYTE, type ClientMsg, type Role, type ServerMsg } from '../../shared/protocol'
import { roomEvents } from './events'
import { clientId } from './identity'
import { useRoom } from './store'

export interface RoomConnection {
  send(m: ClientMsg): void
  sendFrame(b: ArrayBuffer): void
  close(): void
}

const BACKOFF_START = 250
const BACKOFF_MAX = 4000

export function connectRoom(o: {
  giftId: string
  giverKey?: string
  /** The id to say hello with; the tab's own by default. */
  clientId?: string
  wsBase?: string
  WebSocketImpl?: typeof WebSocket
}): RoomConnection {
  const Impl = o.WebSocketImpl ?? WebSocket
  const base = o.wsBase ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
  const url = `${base}/ws?gift=${encodeURIComponent(o.giftId)}`

  let ws: WebSocket | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let backoff = BACKOFF_START
  let final = false

  function connect() {
    timer = undefined
    useRoom.setState({ status: 'connecting' })
    const sock = new Impl(url)
    ws = sock
    sock.binaryType = 'arraybuffer'
    sock.onopen = () => {
      if (ws !== sock) return
      sock.send(JSON.stringify({ t: 'hello', clientId: o.clientId ?? clientId(), giverKey: o.giverKey } satisfies ClientMsg))
    }
    sock.onmessage = (ev: MessageEvent) => {
      if (ws !== sock) return
      onMessage(ev.data)
    }
    sock.onclose = (ev: CloseEvent) => {
      if (ws !== sock) return
      ws = undefined
      if (final) return
      if (ev.code === 4004) {
        final = true
        useRoom.setState({ status: 'closed', error: 'not_found' })
        stopListening()
        return
      }
      useRoom.setState({ status: 'closed' })
      if (ev.code === 1012) {
        schedule(0)
      } else {
        schedule(backoff)
        backoff = Math.min(backoff * 2, BACKOFF_MAX)
      }
    }
  }

  function schedule(ms: number) {
    timer = setTimeout(connect, ms)
  }

  function onMessage(data: unknown) {
    if (typeof data !== 'string') {
      const bytes = new Uint8Array(data as ArrayBuffer)
      const role: Role = bytes[0] === FRAME_ROLE_BYTE.giver ? 'giver' : 'recipient'
      roomEvents.emit({ t: 'frame', role, jpeg: new Blob([bytes.subarray(1)], { type: 'image/jpeg' }) })
      return
    }
    let m: ServerMsg
    try {
      m = JSON.parse(data) as ServerMsg
    } catch {
      return
    }
    switch (m.t) {
      case 'welcome':
        backoff = BACKOFF_START
        useRoom.setState({ status: 'open', you: m.you, room: m.state, gift: m.gift, error: undefined })
        break
      case 'state':
        useRoom.setState({ room: m.state })
        break
      case 'error':
        if (m.code === 'not_found') {
          final = true
          useRoom.setState({ status: 'closed', error: 'not_found' })
          stopListening()
          ws?.close()
        } else {
          roomEvents.emit(m)
        }
        break
      default:
        roomEvents.emit(m)
    }
  }

  const onVisibility = () => {
    if (final || document.visibilityState !== 'visible') return
    if (ws === undefined && timer !== undefined) {
      clearTimeout(timer)
      connect()
    }
  }
  const hasDoc = typeof document !== 'undefined'
  if (hasDoc) document.addEventListener('visibilitychange', onVisibility)
  function stopListening() {
    if (hasDoc) document.removeEventListener('visibilitychange', onVisibility)
  }

  connect()

  return {
    send(m) {
      if (ws?.readyState === 1) ws.send(JSON.stringify(m))
    },
    sendFrame(b) {
      if (ws?.readyState === 1) ws.send(b)
    },
    close() {
      final = true
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      stopListening()
      const s = ws
      ws = undefined
      s?.close()
    },
  }
}
