import type { CSSProperties } from 'react'
import type { LookId } from '../../shared/protocol'

/**
 * Still-life stand-ins for the three.js subjects, drawn once as SVG symbols and reused
 * wherever the UI shows a small "plate" of the gift (chooser, swatches, share header).
 * Mount <SetArtDefs /> once per page, then <BoxArt /> / <PinataArt /> anywhere below it.
 */

/** `core` is the colour of the star's body when the gift opens as a piñata. */
export interface Look { id: LookId; label: string; paper: string; ribbon: string; core: string }

export const LOOKS: readonly Look[] = [
  { id: 'bone-cinnabar', label: 'Bone & cinnabar', paper: '#EDE7DB', ribbon: '#A8301E', core: '#A8301E' },
  { id: 'kraft-ink', label: 'Kraft & ink', paper: '#B8946A', ribbon: '#211E1A', core: '#B8946A' },
  { id: 'fir-brass', label: 'Fir & brass', paper: '#30493C', ribbon: '#C2A163', core: '#30493C' },
  { id: 'midnight-snow', label: 'Midnight & snow', paper: '#232C3F', ribbon: '#EDE7DB', core: '#232C3F' },
]

const DEFS = `
  <filter id="b4" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>
  <filter id="b10" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="10"/></filter>
  <filter id="b18" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="glow" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="5"/></filter>
  <filter id="fibre" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".25 .9" numOctaves="3" seed="8" result="n"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .7 -.22"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  <linearGradient id="gTop" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>
  <linearGradient id="gLeft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".17"/></linearGradient>
  <linearGradient id="gRight" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></linearGradient>
  <linearGradient id="gSheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".34"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <linearGradient id="gFoil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F6E2A8"/><stop offset=".5" stop-color="#C79A3E"/><stop offset="1" stop-color="#8B6622"/></linearGradient>
  <radialGradient id="gSphere" cx=".34" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
  <radialGradient id="gStarShade" cx=".3" cy=".25" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>
  <radialGradient id="gVig" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#1a120a" stop-opacity=".5"/></radialGradient>
  <pattern id="pFringe" width="7" height="33" patternUnits="userSpaceOnUse">
    <rect width="7" height="11" fill="#C92C6D"/><rect y="11" width="7" height="11" fill="#E9A21E"/><rect y="22" width="7" height="11" fill="#17928F"/>
    <path d="M3.5 2v9M3.5 13v9M3.5 24v9" stroke="#000" stroke-opacity=".22" stroke-width=".8"/>
    <path d="M0 .5h7M0 11.5h7M0 22.5h7" stroke="#000" stroke-opacity=".3" stroke-width="1.4"/>
  </pattern>
  <clipPath id="starClip">
    <circle cx="195" cy="250" r="60"/>
    <polygon points="165,208 195,100 225,208" transform="rotate(25.71 195 250)"/><polygon points="165,208 195,100 225,208" transform="rotate(77.14 195 250)"/>
    <polygon points="165,208 195,100 225,208" transform="rotate(128.57 195 250)"/><polygon points="165,208 195,100 225,208" transform="rotate(180 195 250)"/>
    <polygon points="165,208 195,100 225,208" transform="rotate(231.43 195 250)"/><polygon points="165,208 195,100 225,208" transform="rotate(282.86 195 250)"/>
    <polygon points="165,208 195,100 225,208" transform="rotate(334.29 195 250)"/>
  </clipPath>
  <!-- BOX: matte paper, satin ribbon. key light upper-left, soft. -->
  <g id="box">
    <ellipse cx="232" cy="414" rx="172" ry="30" fill="#1c1a17" opacity=".26" filter="url(#b18)"/>
    <polygon points="195,432 305,382 384,402 270,456" fill="#1c1a17" opacity=".3" filter="url(#b10)"/>
    <polygon points="83,381 195,433 307,381 195,446" fill="#14120f" opacity=".6" filter="url(#b4)"/>
    <polygon points="85,250 195,300 195,430 85,380" style="fill:var(--p,#EDE7DB)"/>
    <polygon points="85,250 195,300 195,430 85,380" fill="url(#gLeft)"/>
    <polygon points="195,300 305,250 305,380 195,430" style="fill:var(--p,#EDE7DB)"/>
    <polygon points="195,300 305,250 305,380 195,430" fill="url(#gRight)"/>
    <polygon points="85,250 195,205 305,250 195,300" style="fill:var(--p,#EDE7DB)"/>
    <polygon points="85,250 195,205 305,250 195,300" fill="url(#gTop)"/>
    <polygon points="85,250 195,205 305,250 305,380 195,430 85,380" fill="#3a2c1a" filter="url(#fibre)" opacity=".22"/>
    <!-- ribbon -->
    <polygon points="130,270.5 150,279.5 150,409.5 130,400.5" style="fill:var(--rib,#A8301E)"/>
    <polygon points="130,270.5 150,279.5 150,409.5 130,400.5" fill="url(#gSheen)"/>
    <polygon points="240,279.5 260,270.5 260,400.5 240,409.5" style="fill:var(--rib,#A8301E)"/>
    <polygon points="240,279.5 260,270.5 260,400.5 240,409.5" fill="#000" opacity=".3"/>
    <polygon points="130,270.5 150,279.5 260,231.6 240,223.4" style="fill:var(--rib,#A8301E)"/>
    <polygon points="130,231.6 150,223.4 260,270.5 240,279.5" style="fill:var(--rib,#A8301E)"/>
    <polygon points="130,231.6 150,223.4 260,270.5 240,279.5" fill="#fff" opacity=".13"/>
    <!-- lid seam -->
    <polygon points="85,277 195,327 305,277 305,285 195,335 85,285" fill="#000" opacity=".11"/>
    <polyline points="85,276.5 195,326.5 305,276.5" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="1.1"/>
    <polyline points="85,250 195,300 305,250" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1"/>
    <line x1="195" y1="300" x2="195" y2="430" stroke="#fff" stroke-opacity=".22"/>
  </g>
  <g id="bow">
    <ellipse cx="200" cy="262" rx="64" ry="14" fill="#000" opacity=".28" filter="url(#b4)"/>
    <path d="M189 254C176 268 160 280 142 300L158 305C172 288 186 272 198 258Z" style="fill:var(--rib,#A8301E)"/>
    <path d="M201 254C214 268 232 282 250 298L236 306C222 290 206 274 194 258Z" style="fill:var(--rib,#A8301E)"/>
    <path d="M201 254C214 268 232 282 250 298L236 306C222 290 206 274 194 258Z" fill="#000" opacity=".22"/>
    <path d="M195 249C172 212 120 210 123 240C126 263 168 262 195 251Z" style="fill:var(--rib,#A8301E)"/>
    <path d="M195 249C218 212 270 210 267 240C264 263 222 262 195 251Z" style="fill:var(--rib,#A8301E)"/>
    <path d="M195 249C218 212 270 210 267 240C264 263 222 262 195 251Z" fill="#000" opacity=".14"/>
    <path d="M186 247C170 228 139 225 140 240C141 252 168 253 186 248Z" fill="#000" opacity=".4"/>
    <path d="M204 247C220 228 251 225 250 240C249 252 222 253 204 248Z" fill="#000" opacity=".48"/>
    <path d="M160 219C143 216 128 226 127 238" fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M226 218C240 216 254 220 260 230" fill="none" stroke="#fff" stroke-opacity=".24" stroke-width="2" stroke-linecap="round"/>
    <rect x="185" y="241" width="20" height="17" rx="6" style="fill:var(--rib,#A8301E)"/>
    <rect x="187" y="242.5" width="8" height="5" rx="2.5" fill="#fff" opacity=".3"/>
  </g>

  <!-- PIÑATA: seven-point posadas star, crepe fringe, foil tips -->
  <g id="cone">
    <polygon points="165,208 195,100 225,208" style="fill:var(--c)"/>
    <polygon points="195,100 225,208 195,214" fill="#000" opacity=".2"/>
    <path d="M187.5 127Q195 131 202.500 127M182 147Q195 153 208 147M176.500 166Q195 174 213.500 166M171 186Q195 196 219 186" fill="none" stroke="#000" stroke-opacity=".26" stroke-width="1.3"/>
    <path d="M188 130Q195 134 202 130M182.500 150Q195 156 207.500 150M177 169Q195 177 213 169M171.500 189Q195 199 218.500 189" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="1"/>
    <polygon points="195,100 189,122 201,122" fill="url(#gFoil)"/>
  </g>
  <g id="tassel" fill="none" stroke-width="1.7" stroke-linecap="round">
    <path d="M0 0C-2 12-8 22-10 38" stroke="#E9A21E"/><path d="M0 0C-1 14-3 26-4 44" stroke="#EFEAE0"/>
    <path d="M0 0C1 14 2 26 1 47" stroke="#C92C6D"/><path d="M0 0C2 12 6 24 7 41" stroke="#17928F"/><path d="M0 0C3 10 10 20 13 35" stroke="#F6E2A8"/>
  </g>
  <g id="pinata">
    <path d="M195 -700V194" stroke="#CDBE9E" stroke-width="3.4"/><path d="M195 -700V194" stroke="#3a2f22" stroke-width="3.4" stroke-dasharray="2 3.5" opacity=".55"/>
    <use href="#cone" transform="rotate(25.71 195 250)" style="--c:#C92C6D"/><use href="#cone" transform="rotate(77.14 195 250)" style="--c:#E9A21E"/>
    <use href="#cone" transform="rotate(128.57 195 250)" style="--c:#17928F"/><use href="#cone" transform="rotate(180 195 250)" style="--c:#C9372C"/>
    <use href="#cone" transform="rotate(231.43 195 250)" style="--c:#2B55A8"/><use href="#cone" transform="rotate(282.86 195 250)" style="--c:#2F8B57"/>
    <use href="#cone" transform="rotate(334.29 195 250)" style="--c:#E26A2C"/>
    <circle cx="195" cy="250" r="60" fill="url(#pFringe)"/><circle cx="195" cy="250" r="60" style="fill:var(--core,transparent)" opacity=".86"/><circle cx="195" cy="250" r="60" fill="url(#gSphere)"/>
    <rect x="40" y="95" width="310" height="310" fill="url(#gStarShade)" clip-path="url(#starClip)"/>
    <use href="#tassel" x="260" y="115"/><use href="#tassel" x="341" y="217"/><use href="#tassel" x="312" y="343"/><use href="#tassel" x="195" y="400"/>
    <use href="#tassel" x="78" y="343"/><use href="#tassel" x="49" y="217"/><use href="#tassel" x="130" y="115"/>
    <ellipse cx="195" cy="193" rx="7" ry="3.5" fill="none" stroke="#CDBE9E" stroke-width="2.4"/>
  </g>
`

export function SetArtDefs() {
  return (
    <svg
      width="0" height="0" aria-hidden="true" focusable="false"
      style={{ position: 'absolute' }}
      dangerouslySetInnerHTML={{ __html: `<defs>${DEFS}</defs>` }}
    />
  )
}

interface ArtProps { viewBox: string; className?: string; slice?: boolean }

/** The wrapped box with its bow, in the given paper-and-ribbon look. */
export function BoxArt({ look = 'bone-cinnabar', viewBox, className, slice }: ArtProps & { look?: LookId }) {
  const l = LOOKS.find((x) => x.id === look) ?? LOOKS[0]
  const vars = { '--p': l.paper, '--rib': l.ribbon } as CSSProperties
  return (
    <svg className={className} viewBox={viewBox} preserveAspectRatio={slice ? 'xMidYMid slice' : 'xMidYMid meet'} aria-hidden="true">
      <g style={vars}><use href="#box" /><use href="#bow" /></g>
    </svg>
  )
}

/** The seven-pointed posadas star on its rope; with a `look`, its body takes that look's core colour. */
export function PinataArt({ look, viewBox, className, slice, sway }: ArtProps & { look?: LookId; sway?: boolean }) {
  const core = LOOKS.find((x) => x.id === look)?.core
  const vars = core ? ({ '--core': core } as CSSProperties) : undefined
  return (
    <svg className={className} viewBox={viewBox} preserveAspectRatio={slice ? 'xMidYMid slice' : 'xMidYMid meet'} aria-hidden="true">
      <g style={vars}><g className={sway ? 'ut-sway' : undefined}><use href="#pinata" /></g></g>
    </svg>
  )
}
