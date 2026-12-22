import * as v from 'valibot'

import { number, oneOf } from '#core/tools/input'
import { layerTool, setLayerProperties } from '#core/tools/layer-tool'

import {
  CROSS_AXIS_ALIGNMENTS,
  DIRECTIONS,
  LAYOUT_CHILD_PROPERTIES,
  LAYOUT_PROPERTIES,
  MAIN_AXIS_ALIGNMENTS,
  SIZINGS,
  WRITING_DIRECTIONS
} from './layout-properties'

const distance = (about: string) => v.optional(number(about, { min: 0 }))

export const setLayout = layerTool({
  name: 'set_layout',
  description: 'Set auto-layout (flexbox) on a frame. Direction, alignment, spacing, padding.',
  changes: 'properties',
  id: 'Frame node ID',
  input: {
    direction: v.optional(oneOf(DIRECTIONS, 'Layout direction (keeps current if omitted)')),
    spacing: distance('Gap between items (only changes if provided)'),
    padding: distance('Equal padding on all sides (only changes if provided)'),
    padding_horizontal: distance('Horizontal padding'),
    padding_vertical: distance('Vertical padding'),
    align: v.optional(
      oneOf(MAIN_AXIS_ALIGNMENTS, 'Primary axis alignment (only changes if provided)')
    ),
    counter_align: v.optional(
      oneOf(CROSS_AXIS_ALIGNMENTS, 'Cross axis alignment (only changes if provided)')
    ),
    flow_direction: v.optional(
      oneOf(WRITING_DIRECTIONS, 'Child flow direction for auto-layout. AUTO inherits from parent.')
    )
  },
  run(frame, args, figma) {
    const starts = figma.graph.getNode(args.id)?.layoutMode === 'NONE'
    if (starts && !args.direction) {
      return {
        error: 'Frame has no auto-layout. Pass direction ("HORIZONTAL" or "VERTICAL") to enable it.'
      }
    }
    if (args.direction) frame.layoutMode = args.direction
    // A frame that just became a flex container hugs its children until told otherwise.
    if (starts)
      Object.assign(frame, { primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO' })
    setLayerProperties(frame, args, { ...LAYOUT_PROPERTIES, flow_direction: 'layoutDirection' })
    return { id: args.id, spacing: frame.itemSpacing }
  }
})

export const setLayoutChild = layerTool({
  name: 'set_layout_child',
  description:
    'Configure auto-layout child: sizing (FIXED/HUG/FILL), grow, alignment, absolute positioning.',
  changes: 'properties',
  id: 'Child node ID',
  input: {
    sizing_horizontal: v.optional(oneOf(SIZINGS, 'Horizontal sizing mode')),
    sizing_vertical: v.optional(oneOf(SIZINGS, 'Vertical sizing mode')),
    grow: distance('Flex grow factor (0 = fixed, 1 = grow)'),
    align_self: v.optional(
      oneOf(
        ['INHERIT', ...CROSS_AXIS_ALIGNMENTS, 'BASELINE'],
        'Self alignment override (cross-axis)'
      )
    ),
    positioning: v.optional(
      oneOf(['AUTO', 'ABSOLUTE'], 'ABSOLUTE to take node out of auto-layout flow')
    )
  },
  run: (child, args) => ({
    id: args.id,
    updated: setLayerProperties(child, args, {
      ...LAYOUT_CHILD_PROPERTIES,
      align_self: 'layoutAlign',
      positioning: 'layoutPositioning'
    })
  })
})

const CONSTRAINTS = ['MIN', 'CENTER', 'MAX', 'STRETCH', 'SCALE'] as const

export const setConstraints = layerTool({
  name: 'set_constraints',
  description: 'Set resize constraints for a node within its parent.',
  changes: 'properties',
  input: {
    horizontal: v.optional(oneOf(CONSTRAINTS, 'Horizontal constraint')),
    vertical: v.optional(oneOf(CONSTRAINTS, 'Vertical constraint'))
  },
  run(layer, { id, horizontal, vertical }) {
    const current = layer.constraints
    if (horizontal ?? vertical) {
      layer.constraints = {
        horizontal: horizontal ?? current.horizontal,
        vertical: vertical ?? current.vertical
      }
    }
    return { id, constraints: layer.constraints }
  }
})
