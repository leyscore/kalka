import type { Color, Fill, NodeType, SceneNode, Stroke } from '@kalka/scene-graph'
import { DEFAULT_STROKE_WEIGHT } from '@kalka/scene-graph'
import { readableForeground } from '@kalka/scene-graph/color'

import {
  BLACK,
  DEFAULT_FRAME_FILL,
  DEFAULT_SHAPE_FILL,
  SECTION_CORNER_RADIUS,
  SECTION_DEFAULT_FILLS,
  SECTION_DEFAULT_STROKE,
  type InterfaceTheme
} from '#core/constants'

const INK: Fill = { type: 'SOLID', color: BLACK, opacity: 1, visible: true }

/** The fields a layer of each type starts with, but for those the theme or the page decides. */
const START: Partial<Record<NodeType, Partial<SceneNode>>> = {
  FRAME: { fills: [DEFAULT_FRAME_FILL], clipsContent: true },
  COMPONENT: { fills: [DEFAULT_FRAME_FILL] },
  RECTANGLE: { fills: [DEFAULT_SHAPE_FILL] },
  ELLIPSE: { fills: [DEFAULT_SHAPE_FILL] },
  STAR: { fills: [DEFAULT_SHAPE_FILL] },
  POLYGON: { fills: [DEFAULT_SHAPE_FILL], pointCount: 3 },
  TEXT: { fills: [INK] }
}

/**
 * What a new layer starts with, as Figma gives it from a drawing tool and from the plugin API:
 * frames and components white (frames clipping their content), shapes light grey, lines and
 * vectors a black 1 px stroke, text black, and sections filled for the interface `theme`. A line
 * or vector drawn straight on a page of `background` takes the stroke that shows on it, white on
 * a dark canvas.
 */
export function newLayerDefaults(
  type: NodeType,
  theme: InterfaceTheme = 'light',
  background?: Color
): Partial<SceneNode> {
  if (type === 'SECTION')
    return structuredClone({
      fills: [SECTION_DEFAULT_FILLS[theme]],
      strokes: [SECTION_DEFAULT_STROKE],
      cornerRadius: SECTION_CORNER_RADIUS
    })
  if (type === 'LINE' || type === 'VECTOR') {
    const color = background ? readableForeground(background) : BLACK
    const stroke: Stroke = { ...INK, color, weight: DEFAULT_STROKE_WEIGHT, align: 'CENTER' }
    return structuredClone({ fills: [], strokes: [stroke] })
  }
  return structuredClone(START[type] ?? {})
}
