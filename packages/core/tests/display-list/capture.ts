import { DISPLAY_LIST_STYLES, type CapturedSnapshot } from '#core/display-list'

/** A box of a page as a test describes it, in tree order, each naming its parent by index. */
export interface TestBox {
  name: string
  parent: number
  bounds: [number, number, number, number]
  styles?: Partial<Record<(typeof DISPLAY_LIST_STYLES)[number], string>>
  /** The text of a text node, drawn as one line over its bounds unless `lines` says otherwise. */
  text?: string
  lines?: { bounds: [number, number, number, number]; start: number; length: number }[]
  order?: number
  attributes?: Record<string, string>
}

const DEFAULTS: Partial<Record<(typeof DISPLAY_LIST_STYLES)[number], string>> = {
  display: 'block',
  visibility: 'visible',
  opacity: '1',
  position: 'static',
  'overflow-x': 'visible',
  'overflow-y': 'visible',
  transform: 'none',
  'background-color': 'rgba(0, 0, 0, 0)',
  'background-image': 'none',
  'background-size': 'auto',
  'background-position': '0% 0%',
  'background-clip': 'border-box',
  'outline-style': 'none',
  'box-shadow': 'none',
  color: 'rgb(0, 0, 0)',
  'font-family': 'Inter',
  'font-size': '16px',
  'font-weight': '400',
  'font-style': 'normal',
  'letter-spacing': 'normal',
  'text-decoration-line': 'none',
  'text-shadow': 'none',
  filter: 'none',
  'backdrop-filter': 'none',
  'mix-blend-mode': 'normal',
  'mask-image': 'none',
  'clip-path': 'none',
  direction: 'ltr',
  'writing-mode': 'horizontal-tb'
}

/** A `DOMSnapshot.captureSnapshot` answer for a page of `boxes`, as Chromium would give it. */
export function captured(boxes: readonly TestBox[]): CapturedSnapshot {
  const strings: string[] = []
  const intern = (value: string) => {
    const at = strings.indexOf(value)
    return at === -1 ? strings.push(value) - 1 : at
  }
  const textBoxes = {
    layoutIndex: [] as number[],
    bounds: [] as number[][],
    start: [] as number[],
    length: [] as number[]
  }
  for (const [index, box] of boxes.entries()) {
    if (box.text === undefined) continue
    for (const line of box.lines ?? [{ bounds: box.bounds, start: 0, length: box.text.length }]) {
      textBoxes.layoutIndex.push(index)
      textBoxes.bounds.push(line.bounds)
      textBoxes.start.push(line.start)
      textBoxes.length.push(line.length)
    }
  }
  return {
    strings,
    documents: [
      {
        nodes: {
          parentIndex: boxes.map((box) => box.parent),
          nodeType: boxes.map((box) => (box.text === undefined ? 1 : 3)),
          nodeName: boxes.map((box) => intern(box.name)),
          attributes: boxes.map((box) =>
            Object.entries(box.attributes ?? {}).flatMap(([name, value]) => [
              intern(name),
              // Chromium gives an empty string no index.
              value === '' ? -1 : intern(value)
            ])
          )
        },
        layout: {
          nodeIndex: boxes.map((_, index) => index),
          styles: boxes.map((box) =>
            DISPLAY_LIST_STYLES.map((name) => {
              const value = box.styles?.[name] ?? DEFAULTS[name]
              return value === undefined ? -1 : intern(value)
            })
          ),
          bounds: boxes.map((box) => box.bounds),
          text: boxes.map((box) => (box.text === undefined ? -1 : intern(box.text))),
          paintOrders: boxes.map((box, index) => box.order ?? index)
        },
        textBoxes
      }
    ]
  }
}
