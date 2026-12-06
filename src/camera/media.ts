import type { Tier } from '../scene/quality'

/** The front camera, sized for a face window and a fast enough picture. */
export const VIDEO: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 24, max: 30 },
}
/** A low-tier phone's camera: the windows are 64-96 px (240 px enlarged) and its reaction frames 320 px, so a smaller, slower picture loses nothing. */
export const VIDEO_LOW: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 480 },
  height: { ideal: 360 },
  frameRate: { ideal: 15, max: 20 },
}
/** The voice, cleaned up by the browser: no echo of the other phone's speaker, less room noise, an even level. */
export const AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }

export interface CallProfile {
  video: MediaTrackConstraints
  audio: MediaTrackConstraints
  /** The mic is live from the start, or muted until its button is pressed. */
  micOn: boolean
  /** A cap on the outgoing picture, bits a second; none leaves it to the browser. */
  maxBitrate?: number
  /** Width of the reaction clip's frames (each one a synchronous JPEG encode while the gift opens). */
  reactionWidth: number
}

/**
 * What this device asks of its camera and mic, by render tier and gift. A low-tier phone is spared:
 * smaller and slower capture, a capped bitrate, lighter reaction frames. In the demo the mic starts
 * muted: a judge who takes the rope with a phone usually has it next to the laptop, and two open mics
 * each playing the other would howl. Its button unmutes it.
 */
export function callProfile(tier: Tier, demo: boolean): CallProfile {
  const low = tier === 'low'
  return {
    video: low ? VIDEO_LOW : VIDEO,
    audio: AUDIO,
    micOn: !demo,
    maxBitrate: low ? 500_000 : undefined,
    reactionWidth: low ? 320 : 480,
  }
}

export type MediaFailure = 'blocked' | 'none'

const refused = (e: unknown) => e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')

/**
 * Asks for the camera and the mic together, in one prompt. A device that lacks one (or has it busy)
 * still gets the other. A refusal is final: the page does not ask again behind the person's back.
 */
export async function openCameraAndMic(
  o: { video: MediaTrackConstraints; audio: MediaTrackConstraints } = { video: VIDEO, audio: AUDIO },
): Promise<{ stream: MediaStream } | { failure: MediaFailure }> {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  // No mediaDevices: an insecure page (plain http on a LAN address) or a browser without a camera API.
  if (!md?.getUserMedia) return { failure: 'blocked' }
  for (const constraints of [{ video: o.video, audio: o.audio }, { video: o.video, audio: false }, { video: false, audio: o.audio }]) {
    try {
      return { stream: await md.getUserMedia(constraints) }
    } catch (e) {
      if (refused(e)) return { failure: 'blocked' }
    }
  }
  return { failure: 'none' }
}

/** Whether the browser already allows both, so the call may come back by itself after a reload without a prompt. */
export async function alreadyAllowed(): Promise<boolean> {
  try {
    const q = (name: string) => navigator.permissions.query({ name: name as PermissionName })
    const [cam, mic] = await Promise.all([q('camera'), q('microphone')])
    return cam.state === 'granted' && mic.state === 'granted'
  } catch {
    return false
  }
}

/** The camera playing in a detached, muted video element: the source for the reaction clip and the flipbook. */
export function playingVideo(stream: MediaStream): HTMLVideoElement {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  void video.play().catch(() => {
    /* frames start once the page lets it play */
  })
  return video
}
