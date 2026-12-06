/** The front camera, sized for a face window and a fast enough picture. */
export const VIDEO: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 24, max: 30 },
}
/** The voice, cleaned up by the browser: no echo of the other phone's speaker, less room noise, an even level. */
export const AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }

export type MediaFailure = 'blocked' | 'none'

const refused = (e: unknown) => e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')

/**
 * Asks for the camera and the mic together, in one prompt. A device that lacks one (or has it busy)
 * still gets the other. A refusal is final: the page does not ask again behind the person's back.
 */
export async function openCameraAndMic(): Promise<{ stream: MediaStream } | { failure: MediaFailure }> {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  // No mediaDevices: an insecure page (plain http on a LAN address) or a browser without a camera API.
  if (!md?.getUserMedia) return { failure: 'blocked' }
  for (const constraints of [{ video: VIDEO, audio: AUDIO }, { video: VIDEO, audio: false }, { video: false, audio: AUDIO }]) {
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
