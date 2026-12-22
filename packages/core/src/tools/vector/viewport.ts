import * as v from 'valibot'

import { computeBounds } from '@kalka/scene-graph/geometry'

import { number, textList } from '#core/tools/input'
import { existingLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const viewportGet = defineTool({
  name: 'viewport_get',
  description: 'See which part of the canvas is in view: its center and the zoom.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({}),
  execute: ({ viewport }) => viewport
})

export const viewportSet = defineTool({
  name: 'viewport_set',
  description: 'Move the view of the canvas to a point, at a given zoom.',
  execution: RUN.view,
  input: v.strictObject({
    x: number('X of the point to center on'),
    y: number('Y of the point to center on'),
    zoom: number('Zoom, 1 being actual size', { min: 0.01 })
  }),
  execute(figma, view) {
    const { x, y, zoom } = view
    figma.viewport = { center: { x, y }, zoom }
    return view
  }
})

export const viewportZoomToFit = defineTool({
  name: 'viewport_zoom_to_fit',
  description: 'Bring layers into view, centered on the canvas.',
  execution: RUN.view,
  input: v.strictObject({ ids: textList('IDs of the layers to show') }),
  execute(figma, { ids }) {
    const boxes = existingLayers(figma, ids).map((layer) => layer.absoluteBoundingBox)
    if (boxes.length === 0) return { error: 'No valid nodes found' }
    const around = computeBounds(boxes)
    const middle = (start: number, length: number) => start + length / 2
    const center = { x: middle(around.x, around.width), y: middle(around.y, around.height) }
    figma.viewport = { zoom: 1, center }
    return { bounds: around, center }
  }
})
