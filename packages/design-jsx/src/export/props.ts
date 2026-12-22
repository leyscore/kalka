import type { NodeType, SceneNode } from '@kalka/scene-graph'

import {
  cellProps,
  cornerProps,
  filledSizeProps,
  isPlacedByParent,
  layoutProps,
  laysOutChildren,
  positionProps,
  sizeProps,
  stackAlignmentProps
} from './box'
import { interactionProps } from './interactions'
import { effectProps, fillProps, strokeProps } from './paints'
import type { ExportSource } from './source'
import { constraintProps, stateProps } from './state'
import { textResizeProp, typographyProps } from './text'
import { flag, unless, type JSXProp, type JSXValue } from './value'

/** The element each type of layer is written as. Layers of other types are left out. */
export const LAYER_TAGS: Partial<Record<NodeType, string>> = {
  FRAME: 'Frame',
  TEXT: 'Text',
  RECTANGLE: 'Rectangle',
  ROUNDED_RECTANGLE: 'Rectangle',
  ELLIPSE: 'Ellipse',
  LINE: 'Line',
  STAR: 'Star',
  POLYGON: 'Polygon',
  VECTOR: 'Vector',
  GROUP: 'Group',
  SECTION: 'Section',
  COMPONENT: 'Component',
  // Written as the frames they draw, so the code stands on its own.
  COMPONENT_SET: 'Frame',
  INSTANCE: 'Frame'
}

/** The props an element is written with, in order. One set again keeps its place. */
export class PropSheet {
  private readonly values = new Map<string, JSXValue>()

  add(props: Iterable<JSXProp>): void {
    for (const [name, value] of props) if (value !== undefined) this.values.set(name, value)
  }

  has(name: string): boolean {
    return this.values.has(name)
  }

  entries(): [name: string, value: JSXValue][] {
    return [...this.values]
  }
}

const toHundredth = (value: number): number => Math.round(value * 100) / 100

function appearanceProps(layer: SceneNode): JSXProp[] {
  const { blendMode, cornerSmoothing, opacity, rotation } = layer
  const blends = blendMode !== 'PASS_THROUGH' && blendMode !== 'NORMAL'
  return [
    ...fillProps(layer),
    ...strokeProps(layer),
    ...cornerProps(layer),
    ['cornerSmoothing', cornerSmoothing > 0 ? cornerSmoothing : undefined],
    ['opacity', opacity < 1 ? toHundredth(opacity) : undefined],
    ['rotate', rotation === 0 ? undefined : toHundredth(rotation)],
    ['blendMode', blends ? blendMode.toLowerCase() : undefined],
    ['overflow', flag(layer.clipsContent) && 'hidden'],
    ...effectProps(layer)
  ]
}

/** The points a star or polygon has when JSX does not say, and how deep a star's go. */
const STAR_POINTS = 5
const STAR_INNER_RADIUS = 0.382
const POLYGON_POINTS = 3

function shapeProps({ type, pointCount, starInnerRadius }: SceneNode): JSXProp[] {
  if (type === 'POLYGON') return [['points', unless(POLYGON_POINTS, pointCount)]]
  if (type !== 'STAR') return []
  return [
    ['points', unless(STAR_POINTS, pointCount)],
    ['innerRadius', unless(STAR_INNER_RADIUS, starInnerRadius)]
  ]
}

/** What a layer is written with: everything about it that JSX would not give it by default. */
export function layerProps(source: ExportSource, layer: SceneNode): PropSheet {
  const sheet = new PropSheet()
  const parent = source.parentOf(layer)
  const { type, name, layoutMode } = layer

  if (name !== '') sheet.add([['name', unless<string>(type, name)]])
  sheet.add(positionProps(layer, parent))
  sheet.add(sizeProps(layer, parent))
  sheet.add(filledSizeProps(source, layer, parent))
  if (parent?.layoutMode === 'GRID') sheet.add(cellProps(layer))
  if (laysOutChildren(layer)) {
    if (layoutMode !== 'GRID') sheet.add(stackAlignmentProps(layer))
    sheet.add(layoutProps(layer))
  }
  sheet.add(appearanceProps(layer))
  if (type === 'TEXT') {
    sheet.add(typographyProps(layer))
    const grows = laysOutChildren(parent) && layer.layoutGrow > 0
    sheet.add([textResizeProp(layer, grows || sheet.has('w'))])
  }
  sheet.add(shapeProps(layer))
  if (!isPlacedByParent(layer, parent)) sheet.add(constraintProps(layer))
  sheet.add(stateProps(source, layer))
  sheet.add(interactionProps(source.graph, layer))
  return sheet
}
