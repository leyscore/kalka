import { capitalize } from 'es-toolkit/string'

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

/** The types of layers whose element is called what they are. */
const NAMED_AS_TYPE = [
  ...(['FRAME', 'SECTION', 'GROUP', 'COMPONENT', 'TEXT'] as const),
  ...(['RECTANGLE', 'ELLIPSE', 'POLYGON', 'STAR', 'LINE', 'VECTOR'] as const)
]

/** The element a type of layer is written as. Layers of a type without one are left out. */
const LAYER_TAGS = new Map<NodeType, string>([
  ...NAMED_AS_TYPE.map((type) => [type, capitalize(type)] as const),
  ['ROUNDED_RECTANGLE', 'Rectangle'],
  // Written as the frames they draw, so the code stands on its own.
  ['COMPONENT_SET', 'Frame'],
  ['INSTANCE', 'Frame']
])

export const layerTag = ({ type }: SceneNode): string | undefined => LAYER_TAGS.get(type)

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
