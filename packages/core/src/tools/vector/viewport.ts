import * as v from 'valibot'

import { computeBounds } from '@kalka/scene-graph/geometry'

import { number, textList } from '#core/tools/input'
import { existingLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const viewportGet = defineTool({
  name: 'viewport_get',
  description: 'Get current viewport position and zoom level.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({}),
  execute: ({ viewport }) => viewport
})

export const viewportSet = defineTool({
  name: 'viewport_set',
  description: 'Set viewport position and zoom.',
  execution: RUN.view,
  input: v.strictObject({
    x: number('Center X'),
    y: number('Center Y'),
    zoom: number('Zoom level', { min: 0.01 })
  }),
  execute(figma, view) {
    const { x, y, zoom } = view
    figma.viewport = { center: { x, y }, zoom }
    return view
  }
})

export const viewportZoomToFit = defineTool({
  name: 'viewport_zoom_to_fit',
  description: 'Zoom viewport to fit specified nodes.',
  execution: RUN.view,
  input: v.strictObject({ ids: textList('Node IDs to fit in view') }),
  execute(figma, { ids }) {
    const boxes = existingLayers(figma, ids).map((layer) => layer.absoluteBoundingBox)
    if (boxes.length === 0) return { error: 'No valid nodes found' }
    const bounds = computeBounds(boxes)
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    figma.viewport = { center, zoom: 1 }
    return { center, bounds }
  }
})
