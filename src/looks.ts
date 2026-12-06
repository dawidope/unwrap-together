import type { LookId } from '../shared/protocol'

/** How the ribbon is woven: glossy satin, matte cotton grosgrain, or metallic lamé. */
export type RibbonFinish = 'satin' | 'grosgrain' | 'lame'
/** What the sheet is: smooth stock, flecked kraft, ribbed laid paper, or a dark sheet with a dusting of pale flecks. */
export type PaperFinish = 'smooth' | 'kraft' | 'laid' | 'snow'

/**
 * One way to wrap a gift. Every hex is the colour as it should be SEEN: the
 * UI paints it as it is, and the 3D set works out the albedo that the key
 * light and the film curve turn into it (`studioAlbedo` in `scene/theme`).
 */
export interface Look {
  id: LookId
  label: string
  /** The wrapping paper of the box. */
  paper: string
  paperFinish: PaperFinish
  /** The ribbon and bow of the box. */
  ribbon: string
  ribbonFinish: RibbonFinish
  /** A third colour that sits well beside the two. */
  accent: string
  /** The body of the piñata star, between its seven posadas cones. */
  core: string
  /** The narrow bands of crepe round that body. */
  trim: string
}

/** The one list of looks: the create screen's swatches and the 3D scene both read it. */
export const LOOK_LIST: readonly Look[] = [
  {
    id: 'bone-cinnabar', label: 'Bone & cinnabar',
    paper: '#EFEAE0', paperFinish: 'smooth', ribbon: '#A8301E', ribbonFinish: 'satin',
    accent: '#A88645', core: '#A8301E', trim: '#EFEAE0',
  },
  {
    id: 'kraft-ink', label: 'Kraft & ink',
    paper: '#B8946A', paperFinish: 'kraft', ribbon: '#26221E', ribbonFinish: 'grosgrain',
    accent: '#EFEAE0', core: '#B8946A', trim: '#26221E',
  },
  {
    id: 'fir-brass', label: 'Fir & brass',
    // The gift lies on spruce-green paper (`#1F4A3A`, lit up to `#47836A`): this fir is the darker,
    // bluer green of the two, so the box stands out from the sheet as a shape and not only by its ribbon.
    paper: '#1B3A31', paperFinish: 'laid', ribbon: '#BD9A55', ribbonFinish: 'lame',
    accent: '#EFEAE0', core: '#2F5B45', trim: '#BD9A55',
  },
  {
    id: 'midnight-snow', label: 'Midnight & snow',
    paper: '#1D3557', paperFinish: 'snow', ribbon: '#F1EEE7', ribbonFinish: 'satin',
    accent: '#A88645', core: '#263A66', trim: '#F1EEE7',
  },
]

export const LOOKS = Object.fromEntries(LOOK_LIST.map((l) => [l.id, l])) as Record<LookId, Look>
