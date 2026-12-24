import { omitBy } from 'es-toolkit/object'
import * as v from 'valibot'

import { assertNodeEditable } from '#core/editor/capabilities'
import { flag, number, oneOf, text } from '#core/tools/input'
import { layerTool, setLayerProperties } from '#core/tools/layer-tool'
import { writeLayer } from '#core/tools/layers'

import { WRITING_DIRECTIONS } from './layout-properties'

export const updateNode = layerTool({
  name: 'update_node',
  description:
    'Update properties of an existing node: position, size, opacity, corner radius, visibility, ' +
    'text, font.',
  changes: 'properties',
  input: {
    x: v.optional(number('X position')),
    y: v.optional(number('Y position')),
    width: v.optional(number('Width', { min: 1 })),
    height: v.optional(number('Height', { min: 1 })),
    opacity: v.optional(number('Opacity (0-1)', { min: 0, max: 1 })),
    corner_radius: v.optional(number('Corner radius', { min: 0 })),
    visible: v.optional(flag('Visibility')),
    text: v.optional(text('Text content (TEXT nodes)')),
    text_direction: v.optional(oneOf(WRITING_DIRECTIONS, 'Text direction for TEXT nodes')),
    flow_direction: v.optional(
      oneOf(WRITING_DIRECTIONS, 'Auto-layout flow direction for FRAME nodes')
    ),
    font_size: v.optional(number('Font size', { min: 1 })),
    font_weight: v.optional(number('Font weight (100-900)', { min: 100, max: 900 })),
    name: v.optional(text('Layer name'))
  },
  run(layer, args, figma) {
    const { id, width, height } = args
    assertNodeEditable(figma.graph, id)

    const updated = setLayerProperties(layer, args, { x: 'x', y: 'y' })
    if (width !== undefined || height !== undefined) {
      layer.resize(width ?? layer.width, height ?? layer.height)
      updated.push('size')
    }
    updated.push(
      ...setLayerProperties(layer, args, {
        opacity: 'opacity',
        corner_radius: 'cornerRadius',
        visible: 'visible',
        name: 'name'
      })
    )

    const stored = omitBy(
      {
        text: args.text,
        textDirection: args.text_direction,
        layoutDirection: args.flow_direction,
        fontSize: args.font_size,
        fontWeight: args.font_weight
      },
      (value) => value === undefined
    )
    const storedNames = Object.keys(stored)
    if (storedNames.length > 0) writeLayer(figma.graph, id, stored)
    return { id, updated: [...updated, ...storedNames] }
  }
})
