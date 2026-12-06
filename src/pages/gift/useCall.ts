import { useCallback, useEffect, useRef, useState } from 'react'
import { debugHold } from '../../camera/debug'
import type { Role } from '../../../shared/protocol'
import { sendFlipbook } from '../../camera/flipbook'
import { alreadyAllowed, callProfile, openCameraAndMic, playingVideo, type MediaFailure } from '../../camera/media'
import { CallLink, type CallView } from '../../camera/rtc'
import { takeSignals } from '../../camera/signals'
import { FALLBACK_FPS, shouldStopMedia, type SeatRole } from '../../camera/rtcLogic'
import { roomEvents } from '../../net/events'
import { getQualityTier } from '../../scene/quality'
import { useLive } from './liveStore'
import type { RoomLine } from './useGiftRoom'

/** A partner frame older than this is a stale face: take it down. */
const STALE_MS = 1500
/** This tab had the camera and mic on: after a reload they come back by themselves (if the browser already allows them). */
const REMEMBER = 'ut.call'

const remembered = () => {
  try {
    return sessionStorage.getItem(REMEMBER) === '1'
  } catch {
    return false
  }
}
const remember = (on: boolean) => {
  try {
    if (on) sessionStorage.setItem(REMEMBER, '1')
    else sessionStorage.removeItem(REMEMBER)
  } catch {
    /* storage blocked: the call just does not come back by itself */
  }
}
/** `?rtc=off`: the call never connects device to device, so the flipbook fallback can be tried on any network. */
const rtcOff = () => typeof location !== 'undefined' && new URLSearchParams(location.search).get('rtc') === 'off'

export interface Call {
  /** Camera and mic asked for (on, or the browser is still asking). */
  on: boolean
  /** Why the camera and mic could not be had, if they could not. */
  failure: MediaFailure | null
  hasMic: boolean
  micOn: boolean
  toggle(on: boolean): void
  toggleMic(): void
  /** Lets the partner's voice play; call it from a tap. */
  unlockAudio(): void
  /** This device's camera, playing in a detached video: the source of the reaction clip. Null while off. */
  video: HTMLVideoElement | null
  /** Width of the reaction clip's frames on this device (smaller on a low-tier phone). */
  reactionWidth: number
}

/**
 * The live call between the two seat holders: camera and mic on this device (off until asked), the
 * picture and voice straight between the two devices (WebRTC, signalled through the room), and, when
 * the two devices cannot reach each other, a flipbook of the camera through the room instead (no voice).
 * Nothing of it is stored. The faces and the call's state go to the live store, so only the presence
 * line renders when they change.
 */
/** The partner's voice plays from a detached player; with `?debug` the panel may look at it. */
function voicePlayer(): HTMLAudioElement {
  const a = Object.assign(new Audio(), { autoplay: true })
  const h = debugHold()
  if (h) h.voice = a
  return a
}

export function useCall(o: {
  line: RoomLine
  you: Role
  /** The other seat. */
  partner: Role | null
  /** The gift is being opened live: the only time there is a call (and a switch for it). */
  live: boolean
  /** The other seat holder is here, and is a person (not the demo's elf). */
  here: boolean
  /** The room's socket is up. */
  online: boolean
  /** A demo gift: the mic starts muted (a judge's phone and laptop side by side would howl). */
  demo: boolean
}): Call {
  const { line } = o
  // Decided once per visit: what to ask of the camera and mic on this device, for this gift.
  const [profile] = useState(() => callProfile(getQualityTier(), o.demo))
  const seatNow = o.you === 'giver' || o.you === 'recipient' ? o.you : null
  // The seat the call works with. It follows the room only while connected, so whatever the page
  // holds during a reconnect is never taken for losing the seat (see the effect further down).
  const [seat, setSeat] = useState<SeatRole | null>(seatNow)
  const held = useRef<SeatRole | null>(seatNow)
  const [on, setOn] = useState(false)
  const [failure, setFailure] = useState<MediaFailure | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const [micOn, setMicOn] = useState(true)
  const link = useRef<CallLink | null>(null)
  /** Counts every change of mind, so a camera that opens late knows it is no longer wanted. */
  const ask = useRef(0)
  /** The switch has been used on this page (by hand, or by the restore after a reload). */
  const touched = useRef(false)
  const current = useRef<MediaStream | null>(null)

  // --- the partner's voice ---
  const audio = useRef<HTMLAudioElement | null>(null)
  const playVoice = useCallback(() => {
    const a = audio.current
    if (!a || !a.srcObject) return
    a.play().then(
      () => useLive.setState({ deaf: false }),
      (e: unknown) => {
        if (e instanceof DOMException && e.name === 'NotAllowedError') useLive.setState({ deaf: true })
      },
    )
  }, [])
  const unlockAudio = useCallback(() => {
    // On a phone a media element may only start with sound from a tap; one started there stays allowed.
    audio.current ??= voicePlayer()
    const a = audio.current
    if (a.srcObject) playVoice()
    else void a.play().catch(() => undefined)
  }, [playVoice])

  const show = useCallback(
    (v: CallView) => {
      const s = useLive.getState()
      const remote = v.video ? (s.remote?.getVideoTracks()[0] === v.video ? s.remote : new MediaStream([v.video])) : undefined
      useLive.setState({ link: v.link, remote, voice: !!v.audio, unanswered: v.unanswered })
      audio.current ??= voicePlayer()
      const a = audio.current
      const playing = (a.srcObject as MediaStream | null)?.getAudioTracks()[0] ?? null
      if (playing === v.audio) return
      a.srcObject = v.audio ? new MediaStream([v.audio]) : null
      if (v.audio) playVoice()
      else useLive.setState({ deaf: false })
    },
    [playVoice],
  )

  // While the voice is held back, any tap on the page lets it through.
  const deaf = useLive((s) => s.deaf && s.voice)
  useEffect(() => {
    if (!deaf) return
    const events = ['pointerup', 'touchend', 'click', 'keydown'] as const
    for (const e of events) document.addEventListener(e, playVoice, true)
    return () => {
      for (const e of events) document.removeEventListener(e, playVoice, true)
    }
  }, [deaf, playVoice])

  // --- this device's camera and mic ---
  const stopLocal = useCallback(() => {
    const s = current.current
    current.current = null
    s?.getTracks().forEach((t) => t.stop())
    setStream(null)
    setVideo((v) => {
      if (v) v.srcObject = null
      return null
    })
    useLive.setState({ local: undefined })
  }, [])

  const toggle = useCallback(
    (next: boolean) => {
      unlockAudio()
      touched.current = true
      const mine = ++ask.current
      stopLocal()
      setOn(next)
      remember(next)
      if (!next) return
      setFailure(null)
      void openCameraAndMic(profile).then((r) => {
        // Turned off, or the page left, while the browser was still asking.
        if (mine !== ask.current) {
          if ('stream' in r) r.stream.getTracks().forEach((t) => t.stop())
          return
        }
        if ('failure' in r) {
          setFailure(r.failure)
          setOn(false)
          remember(false)
          return
        }
        const s = r.stream
        current.current = s
        // The system took the camera and mic away (another app, a revoked permission): the switch goes off.
        for (const t of s.getTracks()) {
          t.addEventListener('ended', () => {
            if (current.current === s && s.getTracks().every((x) => x.readyState === 'ended')) {
              ask.current++
              stopLocal()
              setOn(false)
            }
          })
        }
        // In the demo the mic starts muted; its button on your own window unmutes it.
        for (const t of s.getAudioTracks()) t.enabled = profile.micOn
        setMicOn(profile.micOn)
        setStream(s)
        setVideo(s.getVideoTracks().length > 0 ? playingVideo(s) : null)
        useLive.setState({ local: s })
        const h = debugHold()
        if (h) h.local = s
      })
    },
    [stopLocal, unlockAudio, profile],
  )

  const toggleMic = useCallback(() => {
    const t = current.current?.getAudioTracks()[0]
    if (!t) return
    t.enabled = !t.enabled
    setMicOn(t.enabled)
  }, [])

  // A reload brings the camera and mic back by themselves, if this tab had them on and the browser
  // still allows them (no prompt out of the blue). The other side's voice still waits for a tap.
  useEffect(() => {
    if (!seat || !o.live || !remembered()) return
    let here = true
    void alreadyAllowed().then((ok) => {
      if (here && ok && !touched.current) toggle(true)
    })
    return () => {
      here = false
    }
  }, [seat, o.live, toggle])

  useEffect(
    () => () => {
      ask.current++
      const s = current.current
      current.current = null
      s?.getTracks().forEach((t) => t.stop())
      const a = audio.current
      if (a) {
        a.pause()
        a.srcObject = null
      }
    },
    [],
  )

  // The room, connected and having just welcomed this side, says which seat it holds. If it holds none
  // any more (the link was opened on another device), a spectator has no switch, so nothing of this
  // device may keep capturing, and the call is not brought back by a reload either. A reconnect in
  // between changes nothing: the seat and the remembered choice stay as they were.
  useEffect(() => {
    if (!o.online) return
    const was = held.current
    held.current = seatNow
    setSeat(seatNow)
    if (!shouldStopMedia(was, o.you, o.online) || (!current.current && !touched.current)) return
    ask.current++
    stopLocal()
    setOn(false)
    remember(false)
  }, [o.online, o.you, seatNow, stopLocal])

  // No call without a live opening. `live` is decided once per visit today, so this never fires; it is
  // here so that the camera can never outlive the switch if that changes.
  useEffect(() => {
    if (o.live || !current.current) return
    ask.current++
    stopLocal()
    setOn(false)
  }, [o.live, stopLocal])

  // --- the call ---
  // Only on a live opening: a revisit, or a page that came after the reveal, has no switch, so it
  // takes no call either (the other side's picture and voice would come in unasked).
  const callable = seat !== null && o.live
  useEffect(() => {
    if (!seat || !o.live) return
    const l = new CallLink({ role: seat, send: (data) => line.send({ t: 'rtc', data }), blocked: rtcOff(), maxBitrate: profile.maxBitrate, onView: show })
    link.current = l
    const off = takeSignals((data) => l.signal(data))
    return () => {
      off()
      l.close()
      if (link.current === l) link.current = null
      show({ link: 'idle', video: null, audio: null, unanswered: false })
    }
  }, [seat, o.live, line, show, profile])

  useEffect(() => {
    link.current?.update({ here: o.here && callable, local: stream })
  }, [o.here, callable, stream])

  // The socket came back (and the room welcomed this side again): the call gets new candidates.
  const wasOnline = useRef(o.online)
  useEffect(() => {
    if (o.online && !wasOnline.current) link.current?.reconnected()
    wasOnline.current = o.online
  }, [o.online])

  // No device-to-device call: this camera goes through the room as a flipbook instead.
  const fallback = useLive((s) => s.link === 'fallback')
  useEffect(() => {
    if (!fallback || !video || !o.here) return
    const f = sendFlipbook(video, line, { fps: FALLBACK_FPS })
    return () => f.stop()
  }, [fallback, video, o.here, line])

  // ...and the partner's, the other way.
  useEffect(() => {
    if (!o.partner || !o.live) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = roomEvents.on((e) => {
      if (e.t !== 'frame' || e.role !== o.partner) return
      useLive.setState({ theirs: e.jpeg })
      clearTimeout(timer)
      timer = setTimeout(() => useLive.setState({ theirs: undefined }), STALE_MS)
    })
    return () => {
      off()
      clearTimeout(timer)
      useLive.setState({ theirs: undefined })
    }
  }, [o.partner, o.live])

  return {
    on,
    failure,
    hasMic: !!stream && stream.getAudioTracks().length > 0,
    micOn,
    toggle,
    toggleMic,
    unlockAudio,
    video,
    reactionWidth: profile.reactionWidth,
  }
}
