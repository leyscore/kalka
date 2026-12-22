import * as v from 'valibot'

import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api'
import { number, oneOf, positionInputs, text } from '#core/tools/input'
import { nodeSummary } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

const SHAPES = {
  FRAME: 'createFrame',
  RECTANGLE: 'createRectangle',
  ELLIPSE: 'createEllipse',
  TEXT: 'createText',
  LINE: 'createLine',
  STAR: 'createStar',
  POLYGON: 'createPolygon',
  SECTION: 'createSection'
} as const satisfies Record<string, keyof FigmaAPI>

const SHAPE_TYPES = Object.keys(SHAPES) as (keyof typeof SHAPES)[]

interface Placement {
  x: number
  y: number
  width: number
  height: number
  parent_id?: string
}

/** Sizes and positions a new layer, then moves it into the parent asked for, when it exists. */
function place(figma: FigmaAPI, layer: FigmaNodeProxy, placement: Placement): void {
  Object.assign(layer, { x: placement.x, y: placement.y })
  layer.resize(placement.width, placement.height)
  if (placement.parent_id) figma.getNodeById(placement.parent_id)?.appendChild(layer)
}

export const createShape = defineTool({
  name: 'create_shape',
  description:
    'Create a shape on the canvas. Use FRAME for containers/cards, RECTANGLE for solid blocks, ' +
    'ELLIPSE for circles, TEXT for labels, LINE for rules and dividers, STAR for starbursts and ' +
    'badges, POLYGON for triangles and regular polygons, and SECTION for page sections. Use ' +
    'create_vector with an SVG path for arbitrary shapes.',
  execution: RUN.edit,
  input: v.strictObject({
    type: oneOf(SHAPE_TYPES, 'Node type'),
    ...positionInputs,
    width: number('Width in pixels', { min: 1 }),
    height: number('Height in pixels', { min: 1 }),
    name: v.optional(text('Node name shown in layers panel')),
    parent_id: v.optional(text('Parent node ID to nest inside'))
  }),
  execute(figma, { type, name, ...placement }) {
    const shape = figma[SHAPES[type]]()
    if (name) shape.name = name
    place(figma, shape, placement)
    return nodeSummary(shape)
  }
})

export const createSlice = defineTool({
  name: 'create_slice',
  description: 'Create a slice (export region) on the canvas.',
  execution: RUN.edit,
  input: v.strictObject({
    ...positionInputs,
    width: number('Width', { min: 1 }),
    height: number('Height', { min: 1 }),
    name: v.optional(text('Slice name')),
    parent_id: v.optional(text('Parent node ID'))
  }),
  execute(figma, { name = 'Slice', ...placement }) {
    const region = Object.assign(figma.createFrame(), { name, fills: [] })
    place(figma, region, placement)
    return nodeSummary(region)
  }
})

export const createPage = defineTool({
  name: 'create_page',
  description: 'Create a new page.',
  execution: RUN.edit,
  input: v.strictObject({ name: text('Page name') }),
  execute(figma, { name }) {
    const { id } = Object.assign(figma.createPage(), { name })
    return { id, name }
  }
})
