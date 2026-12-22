import {
  COMPONENT_LABEL_FONT_SIZE,
  COMPONENT_LABEL_GAP,
  COMPONENT_LABEL_ICON_GAP,
  COMPONENT_LABEL_ICON_SIZE,
  LABEL_FONT_SIZE,
  LABEL_OFFSET_Y,
  SECTION_TITLE_GAP,
  SECTION_TITLE_HEIGHT
} from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'
import type { CanvasLabelKind } from '@kalka/vue'

/** The height of a frame's or component's name field in screen pixels, as Figma draws it. */
const NAME_FIELD_HEIGHT = 18
/** Inter's line box, ascent plus descent, as a share of its size, the box the canvas lays out. */
const INTER_LINE_BOX = 1.21
/** Screen pixels between a section and the title above it. */
const SECTION_FIELD_GAP = 6

/** The canvas point a label's field stands on, above the layer or inside the section around it. */
export function labelAnchor(editor: Editor, node: SceneNode, kind: CanvasLabelKind): Vector {
  const { zoom, panX, panY } = editor.state
  const { x, y } = editor.graph.getAbsolutePosition(node.id)
  // The canvas starts an upright label on a whole screen pixel; the field starts on the same one.
  const onPixel = (position: number, pan: number, shift: number) =>
    (Math.round(position * zoom + pan) - pan + shift) / zoom
  let shift: Vector = { x: 0, y: 0 }
  if (kind === 'component-label')
    // A component's name starts after its diamond.
    shift = { x: COMPONENT_LABEL_ICON_SIZE + COMPONENT_LABEL_ICON_GAP, y: 0 }
  else if (kind === 'section-title' && node.parentId) {
    // A section inside another draws its title inside its top-left corner instead of above it.
    const outer = editor.graph.closest(node.parentId, ({ type }) => type === 'SECTION')
    if (outer) shift = { x: SECTION_TITLE_GAP, y: SECTION_TITLE_GAP * 2 + SECTION_TITLE_HEIGHT }
  }
  return { x: onPixel(x, panX, shift.x), y: onPixel(y, panY, shift.y) }
}

/**
 * How far above its anchor the field ends, so its text sits exactly where the canvas drew the
 * name: the canvas puts the name's line box this far above the layer, and the field centers its
 * line box in its height.
 */
export function labelFieldOffset(kind: CanvasLabelKind): number {
  if (kind === 'section-title') return SECTION_FIELD_GAP
  const [size, gap] =
    kind === 'component-label'
      ? [COMPONENT_LABEL_FONT_SIZE, COMPONENT_LABEL_GAP]
      : [LABEL_FONT_SIZE, LABEL_OFFSET_Y]
  return gap + size - (NAME_FIELD_HEIGHT + size * INTER_LINE_BOX) / 2
}
