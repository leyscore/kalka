import { isValid, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { parseColor } from '@kalka/scene-graph/color'
import { linearGradientTransform } from '@kalka/scene-graph/gradient'
import type { Vector } from '@kalka/scene-graph/primitives'

import { BLACK } from '#core/constants'
import { number, oneOf, text } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'
import { solidPaint } from '#core/tools/paint'

export const STROKE_ALIGNMENTS = ['INSIDE', 'CENTER', 'OUTSIDE'] as const

/** The middles of the edges a gradient can run between, in the layer's unit square. */
const EDGES = {
  top: { x: 0.5, y: 0 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
  right: { x: 1, y: 0.5 }
} satisfies Record<string, Vector>

const GRADIENTS = {
  'top-bottom': linearGradientTransform(EDGES.top, EDGES.bottom),
  'bottom-top': linearGradientTransform(EDGES.bottom, EDGES.top),
  'left-right': linearGradientTransform(EDGES.left, EDGES.right),
  'right-left': linearGradientTransform(EDGES.right, EDGES.left)
}

const GRADIENT_DIRECTIONS = Object.keys(GRADIENTS) as (keyof typeof GRADIENTS)[]

export const setFill = layerTool({
  name: 'set_fill',
  description:
    'Set fill on a node. Solid: color="#ff0000". Linear gradient: gradient="top-bottom" or ' +
    '"left-right" with color (start) and color_end (end).',
  changes: 'properties',
  input: {
    color: text('Color (hex). For gradient: start color.'),
    color_end: v.optional(text('End color for gradient (if omitted, solid fill)')),
    gradient: v.optional(oneOf(GRADIENT_DIRECTIONS, 'Gradient direction'))
  },
  run(layer, { id, color, color_end, gradient }) {
    const start = parseColor(color)
    if (!gradient || !color_end) {
      layer.fills = [solidPaint(start)]
      return { id, color: start }
    }
    const end = parseColor(color_end)
    layer.fills = [
      {
        ...solidPaint(start),
        type: 'GRADIENT_LINEAR',
        gradientStops: [start, end].map((stop, position) => ({ position, color: stop })),
        gradientTransform: { ...GRADIENTS[gradient] }
      }
    ]
    return { id, gradient, start, end }
  }
})

export const setStroke = layerTool({
  name: 'set_stroke',
  description: 'Set the stroke (border) of a node.',
  changes: 'properties',
  input: {
    color: text('Stroke color (hex)'),
    weight: v.optional(number('Stroke weight', { min: 0.1 }), 1),
    align: v.optional(oneOf(STROKE_ALIGNMENTS, 'Stroke alignment'), 'INSIDE')
  },
  run(layer, { id, color: written, weight, align }) {
    const color = parseColor(written)
    layer.strokes = [{ ...solidPaint(color), weight, align }]
    return { id, color, weight }
  }
})

export const setImageFill = layerTool({
  name: 'set_image_fill',
  description: 'Set an image fill on a node from base64-encoded image data.',
  changes: 'document',
  input: {
    image_data: text('Base64-encoded image bytes (PNG, JPEG, or WEBP)'),
    scale_mode: v.optional(oneOf(['FILL', 'FIT', 'CROP', 'TILE'], 'Image scale mode'), 'FILL')
  },
  run(layer, { id, image_data: encoded, scale_mode: scaleMode }, figma) {
    if (!isValid(encoded)) return { error: 'image_data is not valid Base64' }
    const { hash: imageHash } = figma.createImage(toUint8Array(encoded))
    layer.fills = [{ ...solidPaint(BLACK), type: 'IMAGE', imageHash, imageScaleMode: scaleMode }]
    return { id, imageHash, scaleMode }
  }
})
