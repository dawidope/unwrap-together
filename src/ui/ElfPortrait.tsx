import { useEffect, useId, useRef, type JSX } from 'react'

/** How far the head tips at full lean, in degrees, and how far it slides, in portrait units (of 64). */
const HEAD_DEG = 9
const HEAD_SLIDE = 2.2
const BODY_SLIDE = 0.8
const GLANCE = 0.9
/** The bell hangs from the hat's tip: it falls back to plumb and overshoots when the head moves. */
const BELL_PLUMB = 0.85
const BELL_SWING_DEG = 46

const HEAD_K = 90, HEAD_C = 13     // a touch underdamped: the head settles with one small nod
const BELL_K = 70, BELL_C = 5.5    // loose: the bell keeps ringing a moment after
const REST = 0.0015

const clampUnit = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0)

const reducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The stand-in's studio portrait: an original elf in the set's palette, cropped as a chip.
 * `lean` (-1..1) is the rope's x: the head tips after it on a spring, the eyes glance that way
 * and the hat's bell swings behind. `live` lights the tally dot and lets it blink and move;
 * without it (or with reduced motion) the portrait is a still.
 */
export function ElfPortrait(p: { lean?: number; size?: number; live?: boolean }): JSX.Element {
  const { lean = 0, size = 52, live = true } = p
  const clip = useId()
  const head = useRef<SVGGElement>(null)
  const body = useRef<SVGGElement>(null)
  const bell = useRef<SVGGElement>(null)
  const eyes = useRef<SVGGElement>(null)
  const lids = useRef<SVGGElement>(null)
  const sim = useRef({ x: 0, v: 0, b: 0, bv: 0, target: 0, raf: 0, last: 0 })
  const kick = useRef<() => void>(() => {})

  useEffect(() => {
    const s = sim.current
    const draw = () => {
      head.current?.setAttribute('transform', `translate(${(s.x * HEAD_SLIDE).toFixed(3)} 0) rotate(${(s.x * HEAD_DEG).toFixed(3)} 32 50)`)
      body.current?.setAttribute('transform', `translate(${(s.x * BODY_SLIDE).toFixed(3)} 0)`)
      eyes.current?.setAttribute('transform', `translate(${(s.x * GLANCE).toFixed(3)} 0)`)
      const swing = -s.x * HEAD_DEG * BELL_PLUMB + (s.b - s.x) * BELL_SWING_DEG
      bell.current?.setAttribute('transform', `rotate(${swing.toFixed(3)} 12.6 11.6)`)
    }
    if (!live || reducedMotion()) {
      s.x = s.v = s.b = s.bv = 0
      draw()
      kick.current = () => {}
      return
    }
    const frame = (t: number) => {
      const dt = Math.min(0.032, s.last ? (t - s.last) / 1000 : 0.016)
      s.last = t
      s.v += (HEAD_K * (s.target - s.x) - HEAD_C * s.v) * dt
      s.x += s.v * dt
      s.bv += (BELL_K * (s.x - s.b) - BELL_C * s.bv) * dt
      s.b += s.bv * dt
      draw()
      const still = Math.abs(s.target - s.x) < REST && Math.abs(s.v) < REST &&
        Math.abs(s.x - s.b) < REST && Math.abs(s.bv) < REST
      s.raf = still ? 0 : requestAnimationFrame(frame)
    }
    kick.current = () => {
      if (s.raf) return
      s.last = 0
      s.raf = requestAnimationFrame(frame)
    }
    kick.current()

    // a blink every 3–6 s, now and then a double one
    let timer: ReturnType<typeof setTimeout>
    const setLids = (shut: boolean) => {
      eyes.current?.setAttribute('opacity', shut ? '0' : '1')
      lids.current?.setAttribute('opacity', shut ? '1' : '0')
    }
    const blink = (again: boolean) => {
      setLids(true)
      timer = setTimeout(() => {
        setLids(false)
        timer = again ? setTimeout(() => blink(false), 140) : setTimeout(() => blink(Math.random() < 0.18), 3000 + Math.random() * 3000)
      }, 120)
    }
    timer = setTimeout(() => blink(false), 1200 + Math.random() * 2500)

    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(s.raf)
      s.raf = 0
      setLids(false)
    }
  }, [live])

  useEffect(() => {
    sim.current.target = clampUnit(lean)
    kick.current()
  }, [lean, live])

  return (
    <svg
      className="ut-elf" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="The elf, standing in"
      style={{ display: 'block', flex: 'none', borderRadius: '9.5%', boxShadow: '0 0 0 1px rgba(28,26,23,.18)' }}
    >
      <defs>
        <clipPath id={clip}><rect width="64" height="64" rx="6" /></clipPath>
        <radialGradient id={`${clip}g`} cx="50%" cy="38%" r="70%">
          <stop offset="0" stopColor="#F7F4EE" />
          <stop offset="1" stopColor="#DDD6C8" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="64" height="64" fill={`url(#${clip}g)`} />

        {/* shoulders: an ink tunic with a paper collar cut in points */}
        <g ref={body}>
          <path d="M7 66C8 52 19 46.5 32 46.5S56 52 57 66Z" fill="#1C1A17" />
          <path d="M28.6 44h6.8v6.5h-6.8Z" fill="#DDB796" />
          <path d="M18.5 49.5 23 47l3 5.6 3-4.4 3 5.2 3-5.2 3 4.4 3-5.6 4.5 2.5-3.6 6.2-3.8-2.6-3 4.6-3.1-4-3.1 4-3-4.6-3.8 2.6Z" fill="#F7F4EE" stroke="#CBC3B4" strokeWidth=".5" strokeLinejoin="round" />
          <circle cx="32" cy="59.5" r="1.5" fill="#D9B878" stroke="#A88645" strokeWidth=".5" />
        </g>

        <g ref={head}>
          {/* ears */}
          <path d="M21.5 29.5C16 28.5 11 26 6.5 21.5c1 7.5 6 13.5 14.5 16Z" fill="#EBCDB0" stroke="#1C1A17" strokeOpacity=".28" strokeWidth=".6" strokeLinejoin="round" />
          <path d="M42.5 29.5C48 28.5 53 26 57.5 21.5c-1 7.5-6 13.5-14.5 16Z" fill="#EBCDB0" stroke="#1C1A17" strokeOpacity=".28" strokeWidth=".6" strokeLinejoin="round" />
          <path d="M19.8 31.6c-3.4-.9-6.4-2.6-9.2-5 1.4 3.8 4.4 6.8 8.8 8.6Z" fill="#D9A98A" />
          <path d="M44.2 31.6c3.4-.9 6.4-2.6 9.2-5-1.4 3.8-4.4 6.8-8.8 8.6Z" fill="#D9A98A" />

          {/* face */}
          <path d="M19.5 31c0-8 5.6-12.5 12.5-12.5S44.500 23 44.500 31c0 8.200-5.200 14.500-12.500 14.500S19.500 39.200 19.500 31Z" fill="#EBCDB0" stroke="#1C1A17" strokeOpacity=".28" strokeWidth=".6" />
          <circle cx="24.4" cy="36.6" r="3.3" fill="#A8301E" opacity=".3" />
          <circle cx="39.6" cy="36.6" r="3.3" fill="#A8301E" opacity=".3" />
          <path d="M24.300 27.200q2.300-1.500 4.600-.5M35.100 26.700q2.300-1 4.600.5" fill="none" stroke="#5F5A51" strokeWidth="1" strokeLinecap="round" />
          <g ref={eyes}>
            <ellipse cx="26.800" cy="31.800" rx="1.850" ry="2.350" fill="#1C1A17" />
            <ellipse cx="37.200" cy="31.800" rx="1.850" ry="2.350" fill="#1C1A17" />
            <circle cx="27.400" cy="30.900" r=".65" fill="#F7F4EE" />
            <circle cx="37.800" cy="30.900" r=".65" fill="#F7F4EE" />
          </g>
          <g ref={lids} opacity="0" fill="none" stroke="#1C1A17" strokeWidth="1.2" strokeLinecap="round">
            <path d="M24.800 32.200q2 1.300 4 0M35.200 32.200q2 1.300 4 0" />
          </g>
          <path d="M32.200 33.600q1.500 2.300-.6 2.900" fill="none" stroke="#B98263" strokeWidth="1" strokeLinecap="round" />
          <path d="M27.400 39.200q4.600 4 9.200 0" fill="none" stroke="#1C1A17" strokeWidth="1.300" strokeLinecap="round" />

          {/* felt hat: the tip flops to the left, a brass bell on its end */}
          <path d="M45.800 24C47 13 42.500 4.600 33.500 4 24.500 3.400 16 6.200 12.300 12c4.700-1.700 8.700-1 10.900 1.200C20.500 16 19 19.800 18.200 24Z" fill="#A8301E" />
          <path d="M40.500 9.500c2.600 3.300 3.500 8 3.200 13" fill="none" stroke="#1C1A17" strokeOpacity=".16" strokeWidth="2.400" strokeLinecap="round" />
          <path d="M18.300 24.300Q32 18.300 45.700 24.300" fill="none" stroke="#F7F4EE" strokeWidth="5" strokeLinecap="round" />
          <path d="M18.300 26.600Q32 20.600 45.700 26.600" fill="none" stroke="#1C1A17" strokeOpacity=".14" strokeWidth=".7" strokeLinecap="round" />
          <g ref={bell}>
            <circle cx="12.600" cy="14.600" r="3" fill="#D9B878" stroke="#A88645" strokeWidth=".7" />
            <path d="M10.500 15.300h4.200" stroke="#1C1A17" strokeOpacity=".6" strokeWidth=".7" strokeLinecap="round" />
            <circle cx="12.600" cy="16.400" r=".55" fill="#1C1A17" opacity=".7" />
            <circle cx="11.600" cy="13.500" r=".7" fill="#F7F4EE" opacity=".8" />
          </g>
        </g>

        {/* tally light: the stand-in is on */}
        {live && <circle cx="57" cy="7" r="2.200" fill="#A8301E" stroke="#F7F4EE" strokeOpacity=".9" strokeWidth="1.200" />}
      </g>
    </svg>
  )
}
