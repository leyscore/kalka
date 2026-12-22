import * as v from 'valibot'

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
  'font-feature-settings',
  'border-shape'
] as const

export type StyleName = (typeof DISPLAY_LIST_STYLES)[number]

export const STYLE_INDEX = new Map<string, number>(
  DISPLAY_LIST_STYLES.map((name, index) => [name, index])
)

const Indices = v.array(v.number())
const IndexRows = v.array(v.array(v.number()))

/** Values the protocol gives for the few nodes that have one, by node index. */
const RareStringsSchema = v.object({ index: Indices, value: Indices })

const CapturedDocumentSchema = v.object({
  nodes: v.object({
    parentIndex: v.optional(Indices),
    nodeType: v.optional(Indices),
    nodeName: v.optional(Indices),
    attributes: v.optional(IndexRows),
    currentSourceURL: v.optional(RareStringsSchema)
  }),
  layout: v.object({
    nodeIndex: Indices,
    styles: IndexRows,
    bounds: IndexRows,
    text: Indices,
    paintOrders: v.optional(Indices)
  }),
  textBoxes: v.object({
    layoutIndex: Indices,
    bounds: IndexRows,
    start: Indices,
    length: Indices
  })
})

const CapturedSnapshotSchema = v.object({
  documents: v.array(CapturedDocumentSchema),
  strings: v.array(v.string())
})

/** One document of a `DOMSnapshot.captureSnapshot` answer, as far as a display list reads it. */
export type CapturedDocument = v.InferOutput<typeof CapturedDocumentSchema>

/** A `DOMSnapshot.captureSnapshot` answer taken with {@link DISPLAY_LIST_STYLES}. */
export type CapturedSnapshot = v.InferOutput<typeof CapturedSnapshotSchema>

/**
 * A snapshot as it arrives from the browser's side, as JSON text or already parsed; null when
 * it is not one. Fields a display list does not read are dropped.
 */
export function parseCapturedSnapshot(value: unknown): CapturedSnapshot | null {
  const parsed =
    typeof value === 'string'
      ? v.safeParse(v.pipe(v.string(), v.parseJson(), CapturedSnapshotSchema), value)
      : v.safeParse(CapturedSnapshotSchema, value)
  return parsed.success ? parsed.output : null
}
