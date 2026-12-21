import type { NodeResult } from '@kalka/core/rpc'
import type { Fill } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import { documentCommand } from '#cli/document-command'
import { details, node, typeLabel } from '#cli/format'

const options = {
  id: { type: 'string', description: 'Node ID', required: true }
} as const

/** The first solid fill that shows, such as `#ff0000 50%`. */
function fillLabel(fills: readonly Fill[]): string | undefined {
  const fill = fills.find(({ type, visible }) => type === 'SOLID' && visible)
  if (!fill) return undefined
  const hex = colorToHex(fill.color)
  return fill.opacity < 1 ? `${hex} ${Math.round(fill.opacity * 100)}%` : hex
}

/** The properties that differ from a plain layer's. */
function describe(layer: NodeResult) {
  const { parent, cornerRadius, rotation, opacity, fontFamily, layoutMode } = layer
  const shown = details({
    parent: parent && `${parent.name} (${parent.id})`,
    text: layer.text,
    fill: fillLabel(layer.fills as Fill[]),
    radius: cornerRadius && `${cornerRadius}px`,
    rotate: rotation && `${Math.round(rotation)}°`
  })
  if (opacity < 1) shown.opacity = opacity
  if (!layer.visible) shown.visible = false
  return {
    ...shown,
    ...details({
      locked: layer.locked,
      font: fontFamily && `${layer.fontSize}px ${fontFamily}`,
      layout: layoutMode !== 'NONE' && layoutMode.toLowerCase(),
      children: layer.children
    }),
    ...Object.fromEntries(
      Object.entries(layer.boundVariables).map(([field, name]) => [`var:${field}`, name])
    )
  }
}

export default documentCommand({
  description: 'Show detailed node properties by ID',
  options,
  rpc: 'node',
  request: ({ id }) => ({ id }),
  report: (layer: NodeResult) => {
    const { name, id, width, height, x, y } = layer
    return [node({ type: typeLabel(layer.type), name, id, width, height, x, y }, describe(layer))]
  }
})
