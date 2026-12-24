import type { SceneNode } from '@kalka/scene-graph'
import { px, type CSSDeclarations } from '@kalka/scene-graph/css-model'

const TEXT_ALIGN: Readonly<Record<string, string>> = {
  center: 'center',
  'flex-end': 'right',
  initial: 'left'
}
const VERTICAL_ALIGN: Readonly<Record<string, string>> = {
  center: 'middle',
  'flex-end': 'bottom'
}

/** How a layer lays out what is in it, which a table does in its own way. */
const LAYOUT = /^(?:display|flex|grid|align|justify|place|gap|row-gap|column-gap)(?:$|-)/

const withoutLayout = (styles: CSSDeclarations): CSSDeclarations =>
  Object.fromEntries(Object.entries(styles).filter(([name]) => !LAYOUT.test(name)))

/** Where a layer is, which its table says for a cell. */
const PLACE: ReadonlySet<string> = new Set(['position', 'left', 'top', 'right', 'bottom'])

/** A cell's layer is a row that aligns its content, where the cell has `text-align`. */
function cellStyles(styles: CSSDeclarations): CSSDeclarations {
  const declared: Partial<CSSDeclarations> = styles
  const { 'justify-content': along, 'align-items': across } = declared
  const own = Object.entries(withoutLayout(styles)).filter(([name]) => !PLACE.has(name))
  return {
    ...Object.fromEntries(own),
    ...(along !== undefined && { 'text-align': TEXT_ALIGN[along] ?? 'left' }),
    ...(across !== undefined && { 'vertical-align': VERTICAL_ALIGN[across] ?? 'top' })
  }
}

/** A table's layer is a grid with gaps, where the table has space between its cells. */
function tableStyles(styles: CSSDeclarations, layer: SceneNode): CSSDeclarations {
  const rest = withoutLayout(styles)
  if (!Object.keys(styles).some((name) => name.endsWith('gap'))) return rest
  const [across, down] = [px(layer.gridColumnGap), px(layer.gridRowGap)]
  return {
    ...rest,
    'border-collapse': 'separate',
    'border-spacing': across === down ? across : `${across} ${down}`
  }
}

/** The style edits that make `layer` what it is now, as the element it stands for takes them. */
export function elementStyles(
  tag: string | undefined,
  styles: CSSDeclarations,
  layer: SceneNode
): CSSDeclarations {
  if (tag === 'td' || tag === 'th') return cellStyles(styles)
  return tag === 'table' ? tableStyles(styles, layer) : styles
}
