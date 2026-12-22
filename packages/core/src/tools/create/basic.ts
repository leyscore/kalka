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

/** Where a new layer goes, and how large it is. */
const boxInputs = {
  ...positionInputs,
  width: number('Width in px', { min: 1 }),
  height: number('Height in px', { min: 1 }),
  parent_id: v.optional(text('ID of the layer to put it in (default: the page)'))
}

export const createShape = defineTool({
  name: 'create_shape',
  description:
    'Draw a basic layer. A FRAME holds other layers, as a card or a screen does; a SECTION ' +
    'gathers frames on the page. RECTANGLE, ELLIPSE, POLYGON and STAR are plain shapes, LINE is ' +
    'a rule and TEXT a label. For any other outline, give create_vector an SVG path.',
  execution: RUN.edit,
  input: v.strictObject({
    type: oneOf(SHAPE_TYPES, 'What to draw'),
    ...boxInputs,
    name: v.optional(text('Name to show in the layers panel'))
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
  description: 'Mark an area of the canvas to export as one image.',
  execution: RUN.edit,
  input: v.strictObject({
    ...boxInputs,
    name: v.optional(text('Name of the area (default: Slice)'))
  }),
  execute(figma, { name = 'Slice', ...placement }) {
    const region = Object.assign(figma.createFrame(), { name, fills: [] })
    place(figma, region, placement)
    return nodeSummary(region)
  }
})

export const createPage = defineTool({
  name: 'create_page',
  description: 'Add an empty page to the document.',
  execution: RUN.edit,
  input: v.strictObject({ name: text('Name for the page') }),
  execute(figma, { name }) {
    const { id } = Object.assign(figma.createPage(), { name })
    return { id, name }
  }
})
