import {
  COMPONENT_LABEL,
  LABEL_FONT_SIZE,
  LABEL_OFFSET_Y,
  SECTION_TITLE
} from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'
import type { CanvasLabelKind } from '@kalka/vue'

/** The height of a frame's or component's name field in screen pixels, as Figma draws it. */
const NAME_FIELD_HEIGHT = 18
/**
 * Line height of Inter relative to its font size, as measured from the font's ascent and descent.
 */
const INTER_LINE_BOX = 1.21
/** Screen pixels between a section and the title above it. */
const SECTION_FIELD_GAP = 6

/** The canvas point a label's field stands on, above the layer or inside the section around it. */
export function labelAnchor(editor: Editor, node: SceneNode, kind: CanvasLabelKind): Vector {
  const { zoom, panX, panY } = editor.state
  const { x, y } = editor.graph.getAbsolutePosition(node.id)
  // The canvas rounds label positions to whole pixels; without the same rounding, the name would
  // jump when editing starts.
  const onPixel = (position: number, pan: number, shift: number) =>
    (Math.round(position * zoom + pan) - pan + shift) / zoom
  let shift: Vector = { x: 0, y: 0 }
  if (kind === 'component-label')
    // Leaves room for the component icon.
    shift = { x: COMPONENT_LABEL.icon.size + COMPONENT_LABEL.icon.gap, y: 0 }
  else if (kind === 'section-title' && node.parentId) {
    // Nested sections have their title inside, near the top left corner.
    const outer = editor.graph.closest(node.parentId, ({ type }) => type === 'SECTION')
    if (outer) shift = { x: SECTION_TITLE.gap, y: SECTION_TITLE.gap * 2 + SECTION_TITLE.height }
  }
  return { x: onPixel(x, panX, shift.x), y: onPixel(y, panY, shift.y) }
}

/**
 * Distance from the layer to the bottom of the field, chosen so that the text does not move when
 * the field replaces the drawn name.
 */
export function labelFieldOffset(kind: CanvasLabelKind): number {
  if (kind === 'section-title') return SECTION_FIELD_GAP
  const [size, gap] =
    kind === 'component-label'
      ? [COMPONENT_LABEL.fontSize, COMPONENT_LABEL.gap]
      : [LABEL_FONT_SIZE, LABEL_OFFSET_Y]
  return gap + size - (NAME_FIELD_HEIGHT + size * INTER_LINE_BOX) / 2
}
