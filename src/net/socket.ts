import { binaryKind, type ClientMsg, type ServerMsg } from '../../shared/protocol'
import { roomEvents } from './events'
import { clientId } from './identity'
import { useRoom } from './store'

export interface RoomConnection {
  send(m: ClientMsg): void
  sendFrame(b: ArrayBuffer): void
  /** A voice chunk, mark and all (see VOICE_MARK). */
  sendVoice(b: ArrayBuffer): void
  /** Bytes said but not yet on the wire: a line that is not keeping up. */
  buffered(): number
  close(): void
}

const BACKOFF_START = 250
const BACKOFF_MAX = 4000
/** A connection the room has not welcomed by then is not going to be: give up on it and try again. */
export const WELCOME_TIMEOUT_MS = 8000
/**
 * A page hidden longer than this does not trust its socket when it is shown again: a phone may have
 * dropped the connection without a word, and a socket that looks open would swallow everything.
 */
export const STALE_AFTER_HIDDEN_MS = 10_000

export function connectRoom(o: {
  giftId: string
  giverKey?: string
  /** The id to say hello with; the tab's own by default. */
  clientId?: string
  /** The giver key is one this device remembers, not one from the link (see the hello message). */
  remembered?: boolean
  wsBase?: string
  WebSocketImpl?: typeof WebSocket
}): RoomConnection {
  const Impl = o.WebSocketImpl ?? WebSocket
  const base = o.wsBase ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
  const url = `${base}/ws?gift=${encodeURIComponent(o.giftId)}`

  let ws: WebSocket | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let welcomeTimer: ReturnType<typeof setTimeout> | undefined
  /** The socket a fresh one is replacing; closed once the fresh one is welcomed, so the seat never looks empty. */
  let retiring: WebSocket | undefined
  let hiddenAt: number | undefined
  let backoff = BACKOFF_START
  let final = false

  function connect() {
    timer = undefined
    useRoom.setState({ status: 'connecting' })
    const sock = new Impl(url)
    ws = sock
    sock.binaryType = 'arraybuffer'
    clearTimeout(welcomeTimer)
    welcomeTimer = setTimeout(() => {
      if (ws !== sock || final) return
      abandon(sock)
      retireOld()
      retry()
    }, WELCOME_TIMEOUT_MS)
    sock.onopen = () => {
      if (ws !== sock) return
      sock.send(JSON.stringify({ t: 'hello', clientId: o.clientId ?? clientId(), giverKey: o.giverKey, remembered: o.remembered || undefined } satisfies ClientMsg))
    }
    sock.onmessage = (ev: MessageEvent) => {
      if (ws !== sock) return
      onMessage(ev.data)
    }
    sock.onclose = (ev: CloseEvent) => {
      if (ws !== sock) return
      ws = undefined
      clearTimeout(welcomeTimer)
      retireOld()
      if (final) return
      if (ev.code === 4004) {
        final = true
        useRoom.setState({ status: 'closed', error: 'not_found' })
        stopListening()
        return
      }
      useRoom.setState({ status: 'closed' })
      if (ev.code === 1012) schedule(0)
      else retry()
    }
  }

  function schedule(ms: number) {
    timer = setTimeout(connect, ms)
  }

  function retry() {
    schedule(backoff)
    backoff = Math.min(backoff * 2, BACKOFF_MAX)
  }

  /** Stops listening to a socket and closes it. Nothing it says from now on counts. */
  function abandon(sock: WebSocket) {
    if (ws === sock) ws = undefined
    clearTimeout(welcomeTimer)
    try {
      sock.close()
    } catch {
      /* already closed */
    }
    useRoom.setState({ status: 'closed' })
  }

  function retireOld() {
    const old = retiring
    retiring = undefined
    try {
      old?.close()
    } catch {
      /* already closed */
    }
  }

  function onMessage(data: unknown) {
    if (typeof data !== 'string') {
      // The first byte says what it is (a flipbook frame or a voice chunk) and whose.
      const bytes = new Uint8Array(data as ArrayBuffer)
      const what = binaryKind(bytes[0])
      if (what?.kind === 'frame') roomEvents.emit({ t: 'frame', role: what.role, jpeg: new Blob([bytes.subarray(1)], { type: 'image/jpeg' }) })
      else if (what?.kind === 'voice') roomEvents.emit({ t: 'voice', role: what.role, ulaw: bytes.subarray(1) })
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
        clearTimeout(welcomeTimer)
        retireOld()
        useRoom.setState({ status: 'open', you: m.you, room: m.state, gift: m.gift, error: undefined, giverElsewhere: m.giverElsewhere === true })
        break
      case 'state':
        useRoom.setState({ room: m.state })
        break
      case 'error':
        if (m.code === 'not_found') {
          final = true
          clearTimeout(welcomeTimer)
          retireOld()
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
    if (final) return
    if (document.visibilityState !== 'visible') {
      hiddenAt ??= Date.now()
      return
    }
    const away = hiddenAt === undefined ? 0 : Date.now() - hiddenAt
    hiddenAt = undefined
    if (ws === undefined) {
      // Waiting to try again: try now.
      if (timer !== undefined) {
        clearTimeout(timer)
        connect()
      }
    } else if (away > STALE_AFTER_HIDDEN_MS) {
      // Long enough for the line to have died quietly. Dial again; the old socket is closed once the
      // new one is welcomed (the room's welcome brings everything back), so if it was fine, nobody sees a gap.
      const old = ws
      ws = undefined
      clearTimeout(welcomeTimer)
      retireOld()
      retiring = old
      connect()
    }
  }
  const hasDoc = typeof document !== 'undefined'
  if (hasDoc) {
    document.addEventListener('visibilitychange', onVisibility)
    if (document.visibilityState === 'hidden') hiddenAt = Date.now()
  }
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
    sendVoice(b) {
      if (ws?.readyState === 1) ws.send(b)
    },
    buffered() {
      return ws?.bufferedAmount ?? 0
    },
    close() {
      final = true
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      clearTimeout(welcomeTimer)
      retireOld()
      stopListening()
      const s = ws
      ws = undefined
      s?.close()
    },
  }
}
