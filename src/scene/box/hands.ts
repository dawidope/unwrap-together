import { Plane, Vector3, type Camera, type Object3D } from 'three'
import type { Role, TailPoint } from '../../../shared/protocol'
import { PULL_STALE_MS, clamp01 } from '../../../shared/rules'
import { pointerRay } from './input'
import { HULL } from './layout'
import { createTrack } from './remoteHand'
import type { RibbonRig } from './Ribbon'
import type { Rings } from './rings'

/** Your pull, and where your end of the ribbon is, go to the room this often while you hold it: 25 times a second. */
const SEND_MS = 40
/**
 * A remote pull older than this is shown as let go. The server's own limit is
 * PULL_STALE_MS; the picture waits half as long again, so one late message
 * does not make the other hand twitch.
 */
const SHOWN_STALE_MS = PULL_STALE_MS * 1.5
/** Pulling an end this far (world units) is a pull of 1. */
const PULL_REACH = 0.5
/** Hands pull in a plane this far in front of the knot, so the ribbon runs over the front of the box. */
const PLANE_AHEAD = 1
/** Where the other person's hand starts from, measured from the knot in that plane, if they do not say where it is. */
const THEIR_REST = 0.86

type View = { camera: Camera; width: number; height: number }

const a3 = new Vector3()
const b3 = new Vector3()
const knot = new Vector3()
const forward = new Vector3()
const plane = new Plane()

/** Which tail a role holds: the giver the left one, the recipient the right one. */
export const tailOf = (role: Role): number => (role === 'giver' ? 0 : role === 'recipient' ? 1 : -1)

/**
 * The two hands on the ribbon: your own finger dragging your end, and the
 * other person's pull as the room reports it. `box` is the group the ribbon
 * lives in.
 */
export function createHands(ribbon: RibbonRig, rings: Rings) {
  const s = {
    grabbed: false,
    grabReach: 0,
    own: 0,
    hand: new Vector3(),
    sentAt: 0,
    their: [
      { amount: 0, at: -1e9, shown: 0, placed: false, track: createTrack() },
      { amount: 0, at: -1e9, shown: 0, placed: false, track: createTrack() },
    ],
  }

  /** The plane hands pull in; leaves the point of it straight in front of the knot in `knot`. */
  const pullPlane = (box: Object3D, view: View) => {
    box.updateWorldMatrix(true, false)
    view.camera.getWorldDirection(forward)
    box.localToWorld(knot.set(0, HULL.h, 0)).addScaledVector(forward, -PLANE_AHEAD)
    return plane.setFromNormalAndCoplanarPoint(forward, knot)
  }

  /** The finger at (x, y) px: how far it has pulled its end away from the knot. */
  const drag = (x: number, y: number, box: Object3D, view: View, first = false) => {
    if (!pointerRay(x, y, view).intersectPlane(pullPlane(box, view), a3)) return false
    const reach = a3.distanceTo(knot)
    if (first) s.grabReach = reach
    const pull = (reach - s.grabReach) / PULL_REACH
    s.own = clamp01(pull)
    // Past the mark the ribbon gives no more: the finger goes on, the end stays.
    const give = pull <= 1 ? Math.max(pull, -0.6) : 1 + 0.12 * (1 - Math.exp(-(pull - 1) * 3))
    s.hand.copy(a3).sub(knot).setLength(Math.max(0.2, s.grabReach + give * PULL_REACH)).add(knot)
    return true
  }

  return {
    get grabbed() {
      return s.grabbed
    },
    /** A finger lands: true if it is near enough to this role's end of the ribbon and takes it. */
    grab(x: number, y: number, role: Role, box: Object3D, view: View): boolean {
      const tail = tailOf(role)
      if (tail < 0) return false
      box.updateWorldMatrix(true, false)
      box.localToWorld(ribbon.end(tail, a3)).project(view.camera)
      const reach = Math.min(130, Math.max(64, view.height * 0.12))
      if (Math.hypot((a3.x * 0.5 + 0.5) * view.width - x, (0.5 - a3.y * 0.5) * view.height - y) > reach) return false
      if (!drag(x, y, box, view, true)) return false
      s.grabbed = true
      return true
    },
    drag,
    /** The finger lifts, or the knot gave. True if an end was held. */
    letGo(role: Role): boolean {
      if (!s.grabbed) return false
      s.grabbed = false
      s.own = 0
      ribbon.drop(tailOf(role))
      return true
    },
    /**
     * The room reports somebody's pull, and (from a client that says so) where
     * their end of the ribbon is, in the box's own space. Without a position
     * they have let go, or cannot say: any hand shown for them is dropped.
     */
    receive(role: Role, amount: number, now: number, me: Role, p?: TailPoint): void {
      const tail = tailOf(role)
      if (tail < 0 || tail === tailOf(me)) return
      const their = s.their[tail]
      their.amount = clamp01(amount)
      their.at = now
      if (p) {
        // They say where their hand is. While they hold on it is never guessed at, however late their word is.
        their.placed = true
        their.track.push(now, p[0], p[1], p[2])
      } else {
        their.track.clear()
        // Let go. Whoever takes that end next may be a client that cannot say where its hand is.
        if (their.amount === 0) their.placed = false
      }
    },
    /**
     * One frame while the ribbon is tied: moves both ends and both rings, sends
     * your pull and where your end is, and returns the tension, 0..1.
     */
    update(
      dt: number,
      now: number,
      role: Role,
      interactive: boolean,
      box: Object3D,
      view: View,
      onPull: (amount: number, p?: TailPoint) => void,
    ): number {
      pullPlane(box, view)
      const mine = tailOf(role)
      let tension = 0
      let theirs = -1
      for (let tail = 0; tail < 2; tail++) {
        if (tail === mine) {
          if (s.grabbed) {
            box.worldToLocal(a3.copy(s.hand))
            ribbon.hold(tail, a3.x, a3.y, a3.z, s.own)
          }
          tension += s.own
          continue
        }
        // The other hand, smoothed over the gaps between its messages.
        const their = s.their[tail]
        const want = now - their.at < SHOWN_STALE_MS ? their.amount : 0
        their.shown += (want - their.shown) * (1 - Math.exp(-dt * 12))
        tension += their.shown
        if (their.track.sample(now, a3)) {
          // Their hand, where it really is: the end of their tail goes to it just as yours goes to your finger,
          // whether or not they are pulling yet.
          ribbon.hold(tail, a3.x, a3.y, a3.z, their.shown)
          if (theirs < 0 || their.shown >= s.their[theirs].shown) theirs = tail
        } else if (!their.placed && their.amount > 0 && their.shown > 0.015) {
          // No word of where their hand is (an older client): it pulls straight out, as far as it pulls hard.
          // Only while it pulls: once it has let go, what it pulled fades from the bow but holds nothing.
          a3.setFromMatrixColumn(view.camera.matrixWorld, 0).multiplyScalar(tail === 0 ? -0.5 : 0.5)
          b3.setFromMatrixColumn(view.camera.matrixWorld, 1).multiplyScalar(-0.866)
          a3.add(b3).multiplyScalar(THEIR_REST + their.shown * PULL_REACH).add(knot)
          box.worldToLocal(a3)
          ribbon.hold(tail, a3.x, a3.y, a3.z, their.shown)
          if (theirs < 0 || their.shown > s.their[theirs].shown) theirs = tail
        } else {
          ribbon.drop(tail)
        }
      }

      if (s.grabbed && now - s.sentAt >= SEND_MS) {
        // (Counted on from the last one, not from this frame, or 40 ms would always be rounded up to three frames.)
        s.sentAt = now - s.sentAt > 2 * SEND_MS ? now : s.sentAt + SEND_MS
        // Where the end of your tail has got to, to the millimetre, in the box's own space: the same on every screen.
        ribbon.end(mine, a3)
        onPull(s.own, [Math.round(a3.x * 1000) / 1000, Math.round(a3.y * 1000) / 1000, Math.round(a3.z * 1000) / 1000])
      }

      // Your end of the ribbon wears your ring; theirs shows once they pull.
      if (mine >= 0 && interactive) {
        if (s.grabbed) rings.set(0, s.hand, 1)
        else rings.set(0, box.localToWorld(ribbon.end(mine, a3)), 0.55)
      } else rings.hide(0)
      if (theirs >= 0) rings.set(1, box.localToWorld(ribbon.end(theirs, a3)), 1)
      else rings.hide(1)

      return tension / 2
    },
  }
}
