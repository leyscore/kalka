import * as v from 'valibot'

import { transformVectorNetwork, type VectorNetwork } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'

import { number, positionInputs, text } from '#core/tools/input'
import { nodeSummary, type ToolFailure } from '#core/tools/layers'
import { solidPaint } from '#core/tools/paint'
import { defineTool, RUN } from '#core/tools/schema'
import { parseVectorNetworkJSON } from '#core/tools/vector/network'
import { computeAccurateBounds } from '#core/vector/curve-math'

interface Outline {
  network: VectorNetwork
  /** The size the outline gives its layer; a network given as JSON leaves the layer's own. */
  size?: { width: number; height: number }
}

/** SVG path data as an outline starting at the layer's corner, wherever the path was drawn. */
function outlineFromSVG(data: string): Outline | ToolFailure {
  const drawn = parseSVGPath(data)
  if (drawn.segments.length === 0)
    return { error: 'SVG path data must contain at least one drawable segment' }
  const { x, y, ...size } = computeAccurateBounds(drawn)
  return { network: transformVectorNetwork([1, 0, -x, 0, 1, -y, 0, 0, 1], drawn), size }
}

/** Path data always opens with a move; anything else is taken for a VectorNetwork. */
function readOutline(path: string): Outline | ToolFailure {
  const data = path.trim()
  return /^m/i.test(data) ? outlineFromSVG(data) : parseVectorNetworkJSON(data)
}

export const createVector = defineTool({
  name: 'create_vector',
  description: 'Draw any outline as a vector layer, from SVG path data.',
  execution: RUN.edit,
  input: v.strictObject({
    ...positionInputs,
    name: v.optional(text('Name to show in the layers panel')),
    path: v.optional(
      text(
        'The outline: SVG path data such as "M0 0 L100 0 L50 80 Z", or a VectorNetwork as JSON, such as ' +
          '{"vertices":[{"x":0,"y":0},{"x":10,"y":0}],"segments":[{"start":0,"end":1}],"regions":[]}'
      )
    ),
    parent_id: v.optional(text('ID of the layer to put it in (default: the page)')),
    fill: v.optional(text('Color inside the outline, as hex')),
    stroke: v.optional(text('Color of the outline, as hex')),
    stroke_weight: v.optional(number('Thickness of the outline in px (default: 1)'))
  }),
  execute(figma, { x, y, name, path, fill, stroke, stroke_weight: weight = 1, parent_id }) {
    const outline = path === undefined ? undefined : readOutline(path)
    if (outline && 'error' in outline) return outline

    const vector = Object.assign(figma.createVector(), { x, y })
    if (name) vector.name = name
    if (outline) {
      figma.graph.updateNode(vector.id, { vectorNetwork: outline.network })
      if (outline.size) vector.resize(outline.size.width, outline.size.height)
    }
    if (fill) vector.fills = [solidPaint(parseColor(fill))]
    if (stroke) {
      const paint = solidPaint(parseColor(stroke))
      figma.graph.updateNode(vector.id, { strokes: [{ ...paint, weight, align: 'CENTER' }] })
    }
    if (parent_id) figma.getNodeById(parent_id)?.appendChild(vector)
    return nodeSummary(vector)
  }
})
