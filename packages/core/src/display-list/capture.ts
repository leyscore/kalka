/**
 * The computed styles a display list is made from, in the order they are asked of the browser
 * (`DOMSnapshot.captureSnapshot`'s `computedStyles`) and come back in for each box.
 */
export const DISPLAY_LIST_STYLES = [
  'display',
  'visibility',
  'opacity',
  'position',
  'overflow-x',
  'overflow-y',
  'transform',
  'background-color',
  'background-image',
  'background-size',
  'background-position',
  'background-repeat',
  'background-clip',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'outline-width',
  'outline-style',
  'outline-color',
  'outline-offset',
  'box-shadow',
  'color',
  '-webkit-text-fill-color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-decoration-line',
  'text-shadow',
  '-webkit-text-stroke-width',
  'text-overflow',
  'direction',
  'writing-mode',
  'filter',
  'backdrop-filter',
  'mix-blend-mode',
  'mask-image',
  'clip-path',
  'object-fit',
  'object-position',
  'font-variation-settings',
  'font-feature-settings'
] as const

export type StyleName = (typeof DISPLAY_LIST_STYLES)[number]

export const STYLE_INDEX = new Map<string, number>(
  DISPLAY_LIST_STYLES.map((name, index) => [name, index])
)

/** Values the protocol gives for the few nodes that have one, by node index. */
interface RareStrings {
  index: number[]
  value: number[]
}

/** One document of a `DOMSnapshot.captureSnapshot` answer, as far as a display list reads it. */
export interface CapturedDocument {
  nodes: {
    parentIndex?: number[]
    nodeType?: number[]
    nodeName?: number[]
    attributes?: number[][]
    currentSourceURL?: RareStrings
  }
  layout: {
    nodeIndex: number[]
    styles: number[][]
    bounds: number[][]
    text: number[]
    paintOrders?: number[]
  }
  textBoxes: {
    layoutIndex: number[]
    bounds: number[][]
    start: number[]
    length: number[]
  }
}

/** A `DOMSnapshot.captureSnapshot` answer taken with {@link DISPLAY_LIST_STYLES}. */
export interface CapturedSnapshot {
  documents: CapturedDocument[]
  strings: string[]
}
