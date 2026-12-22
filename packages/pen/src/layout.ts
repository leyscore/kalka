import type { AxisSizingMode, LayoutMode, LayoutSizing, SceneNode } from '@kalka/scene-graph'

import type { PenNode } from './document'
import type { LayerFields } from './paint'
import type { PenSize } from './size'
import type { PenVariables } from './variables'

/** Pencil's word for a layout, which can be CSS's. */
const ROWS = new Set<string | undefined>(['row', 'horizontal'])
const COLUMNS = new Set<string | undefined>(['column', 'vertical'])
const JUSTIFY = new Map<string | undefined, SceneNode['primaryAxisAlign']>([
  ['center', 'CENTER'],
  ['end', 'MAX'],
  ['space-between', 'SPACE_BETWEEN']
])
const ALIGN = new Map<string | undefined, SceneNode['counterAxisAlign']>([
  ['center', 'CENTER'],
  ['end', 'MAX'],
  ['stretch', 'STRETCH']
])

/** How a node lays out its children; a frame that does not say puts them in a row. */
export function layoutModeOf({ type, layout }: PenNode): LayoutMode {
  if (type === 'frame' && layout === undefined) return 'HORIZONTAL'
  if (ROWS.has(layout)) return 'HORIZONTAL'
  return COLUMNS.has(layout) ? 'VERTICAL' : 'NONE'
}

type Sides = Record<'width' | 'height', PenSize>

/** The fields named for a layout's main axis and the one across it, for a width and a height. */
export function axisSizing(mode: LayoutMode, width: AxisSizingMode, height: AxisSizingMode) {
  return mode === 'VERTICAL'
    ? { primaryAxisSizing: height, counterAxisSizing: width }
    : { primaryAxisSizing: width, counterAxisSizing: height }
}

/** How a node lays out its children, or nothing when it leaves them where they are. */
export function layoutFields(
  node: PenNode,
  mode: LayoutMode,
  { width, height }: Sides,
  variables: PenVariables
): LayerFields {
  if (mode === 'NONE') return {}
  // Filling is up to the container, through `placementFields`, so here it is a fixed size.
  const own = ({ sizing }: PenSize) => (sizing === 'HUG' ? 'HUG' : 'FIXED')
  return {
    layoutMode: mode,
    primaryAxisAlign: JUSTIFY.get(node.justifyContent) ?? 'MIN',
    counterAxisAlign: ALIGN.get(node.alignItems) ?? 'MIN',
    itemSpacing: variables.number(node.gap ?? 0),
    ...axisSizing(mode, own(width), own(height))
  }
}

export function paddingFields(padding: PenNode['padding'], variables: PenVariables): LayerFields {
  if (padding === undefined) return {}
  const given = Array.isArray(padding) ? padding : [padding, padding]
  const sides = given.map((side) => variables.number(side))
  // Two values stand for the top and right sides, and for those across from them.
  const [top = 0, right = 0, bottom = 0, left = 0] =
    sides.length === 2 ? [...sides, ...sides] : sides
  return { paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left }
}

/** How a layer takes the space its container's layout has: along it by growing, across by stretching. */
export function placementFields(container: LayoutMode, { width, height }: Sides): LayerFields {
  if (container === 'NONE') return {}
  const [along, across] = container === 'VERTICAL' ? [height, width] : [width, height]
  const fills = ({ sizing }: { sizing: LayoutSizing }) => sizing === 'FILL'
  return {
    ...(fills(along) && { layoutGrow: 1 }),
    ...(fills(across) && { layoutAlignSelf: 'STRETCH' })
  }
}
