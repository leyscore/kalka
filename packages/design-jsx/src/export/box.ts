import { type GridPosition, type GridTrack, type SceneNode, LayerSizing } from '@kalka/scene-graph'

import type { ExportSource } from './source'
import { flag, positive, unless, type JSXProp } from './value'

/** Whether a layer's parent places it, rather than its own x and y. */
export function isPlacedByParent(layer: SceneNode, parent: SceneNode | undefined): boolean {
  return laysOutChildren(parent) && layer.layoutPositioning !== 'ABSOLUTE'
}

export function laysOutChildren(layer: SceneNode | undefined): boolean {
  return layer !== undefined && layer.layoutMode !== 'NONE'
}

export function positionProps(layer: SceneNode, parent: SceneNode | undefined): JSXProp[] {
  if (isPlacedByParent(layer, parent)) return []
  const { x, y } = layer
  // Zero is worth writing where a layout would otherwise place the layer.
  if (laysOutChildren(parent))
    return [
      ['position', 'absolute'],
      ['x', x],
      ['y', y]
    ]
  return [
    ['x', unless(0, x)],
    ['y', unless(0, y)]
  ]
}

function trackList(tracks: readonly GridTrack[]): string | undefined {
  const written = tracks.map(({ sizing, value }) => {
    if (sizing === 'FR') return `${value}fr`
    return sizing === 'FIXED' ? `${value}px` : 'auto'
  })
  return written.length > 0 ? written.join(' ') : undefined
}

function gridProps(layer: SceneNode): JSXProp[] {
  const rows = trackList(layer.gridTemplateRows)
  return [
    ['grid', true],
    ['columns', trackList(layer.gridTemplateColumns)],
    ['rows', rows],
    ['w', positive(layer.width)],
    // Without rows of its own, a grid is as tall as what flows into it.
    ['h', rows && positive(layer.height)],
    ['columnGap', positive(layer.gridColumnGap)],
    ['rowGap', positive(layer.gridRowGap)]
  ]
}

function stackProps(layer: SceneNode): JSXProp[] {
  const isRow = layer.layoutMode === 'HORIZONTAL'
  const along = layer.primaryAxisSizing !== 'HUG'
  const across = layer.counterAxisSizing !== 'HUG'
  const width: JSXProp = ['w', (isRow ? along : across) ? layer.width : undefined]
  const height: JSXProp = ['h', (isRow ? across : along) ? layer.height : undefined]
  return [
    ['flex', isRow ? 'row' : 'col'],
    ['dir', layer.layoutDirection === 'AUTO' ? undefined : layer.layoutDirection.toLowerCase()],
    ...(isRow ? [width, height] : [height, width])
  ]
}

function textSizeProps(layer: SceneNode, parent: SceneNode | undefined): JSXProp[] {
  const { textAutoResize } = layer
  const keepsHeight = textAutoResize === 'NONE' || textAutoResize === 'TRUNCATE'
  // A width the parent decides is written as `fill` or `grow`, not in pixels.
  const isStretched = layer.layoutAlignSelf === 'STRETCH' && parent?.layoutMode === 'VERTICAL'
  const isGrown = layer.layoutGrow > 0 && parent?.layoutMode === 'HORIZONTAL'
  const keepsWidth = textAutoResize !== 'WIDTH_AND_HEIGHT' && !isStretched && !isGrown
  return [
    ['w', keepsWidth ? positive(layer.width) : undefined],
    ['h', keepsHeight ? positive(layer.height) : undefined]
  ]
}

/** How a layer lays its children out, and the size it has of its own. */
export function sizeProps(layer: SceneNode, parent: SceneNode | undefined): JSXProp[] {
  if (layer.layoutMode === 'GRID') return gridProps(layer)
  if (laysOutChildren(layer)) return stackProps(layer)
  if (layer.type === 'TEXT') return textSizeProps(layer, parent)
  return [
    ['w', positive(layer.width)],
    ['h', positive(layer.height)]
  ]
}

/** The size a layer takes from the layout it is in; `fill` replaces a size of its own. */
export function filledSizeProps(
  source: ExportSource,
  layer: SceneNode,
  parent: SceneNode | undefined
): JSXProp[] {
  if (!parent || !laysOutChildren(parent)) return []
  const isColumn = parent.layoutMode === 'VERTICAL'
  // Along a stack the share a layer takes is written as `grow`.
  const grow = parent.layoutMode === 'GRID' ? undefined : positive(layer.layoutGrow)
  const fills = (axis: 'HORIZONTAL' | 'VERTICAL', isAlong: boolean) => {
    // Across it, a layer stretched by `items="stretch"` has that written on the parent.
    const isOwnChoice = isAlong ? grow === undefined : layer.layoutAlignSelf === 'STRETCH'
    return isOwnChoice && LayerSizing.of(source.graph, layer).on(axis) === 'FILL'
      ? 'fill'
      : undefined
  }
  return [
    ['grow', grow],
    ['w', fills('HORIZONTAL', !isColumn)],
    ['h', fills('VERTICAL', isColumn)]
  ]
}

const CELL_ALIGNMENTS: Partial<Record<string, string>> = {
  MIN: 'start',
  CENTER: 'center',
  MAX: 'end',
  STRETCH: 'stretch'
}

/** Where a grid puts a child that does not say. */
const NEXT_CELL: GridPosition = { column: 0, row: 0, columnSpan: 1, rowSpan: 1 }

/** Where a grid's child sits in the grid, and in its cell. */
export function cellProps(layer: SceneNode): JSXProp[] {
  const { column, row, columnSpan, rowSpan } = layer.gridPosition ?? NEXT_CELL
  return [
    ['colStart', positive(column)],
    ['rowStart', positive(row)],
    ['colSpan', columnSpan > 1 ? columnSpan : undefined],
    ['rowSpan', rowSpan > 1 ? rowSpan : undefined],
    ['justifySelf', unless('stretch', CELL_ALIGNMENTS[layer.gridChildHorizontalAlign])],
    ['alignSelf', CELL_ALIGNMENTS[layer.layoutAlignSelf]]
  ]
}

const JUSTIFY: Partial<Record<SceneNode['primaryAxisAlign'], string>> = {
  CENTER: 'center',
  MAX: 'end',
  SPACE_BETWEEN: 'between'
}

const ITEMS: Partial<Record<SceneNode['counterAxisAlign'], string>> = {
  CENTER: 'center',
  MAX: 'end',
  STRETCH: 'stretch',
  BASELINE: 'baseline'
}

/** How a stack spaces and aligns its children. */
export function stackAlignmentProps(layer: SceneNode): JSXProp[] {
  const wraps = layer.layoutWrap === 'WRAP'
  return [
    ['gap', positive(layer.itemSpacing)],
    ['wrap', flag(wraps)],
    ['rowGap', wraps ? positive(layer.counterAxisSpacing) : undefined],
    ['justify', JUSTIFY[layer.primaryAxisAlign]],
    ['items', ITEMS[layer.counterAxisAlign]]
  ]
}

/** What any layout has around and between its children, in the shortest form that says it. */
export function layoutProps(layer: SceneNode): JSXProp[] {
  return [
    ...paddingProps(layer),
    ['reverseZIndex', flag(layer.itemReverseZIndex)],
    ['strokesInLayout', flag(layer.strokesIncludedInLayout)]
  ]
}

function paddingProps(layer: SceneNode): JSXProp[] {
  const { paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left } = layer
  if (top !== bottom || left !== right)
    return [
      ['pt', positive(top)],
      ['pr', positive(right)],
      ['pb', positive(bottom)],
      ['pl', positive(left)]
    ]
  if (top === left) return [['p', unless(0, top)]]
  return [
    ['py', top],
    ['px', left]
  ]
}

export function cornerProps(layer: SceneNode): JSXProp[] {
  if (!layer.independentCorners) return [['rounded', positive(layer.cornerRadius)]]
  const { topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius } = layer
  const others = [topRightRadius, bottomRightRadius, bottomLeftRadius]
  if (others.every((radius) => radius === topLeftRadius))
    return [['rounded', positive(topLeftRadius)]]
  return [
    ['roundedTL', positive(topLeftRadius)],
    ['roundedTR', positive(topRightRadius)],
    ['roundedBR', positive(bottomRightRadius)],
    ['roundedBL', positive(bottomLeftRadius)]
  ]
}
