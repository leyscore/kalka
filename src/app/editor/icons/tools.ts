import type { Component } from 'vue'
import IconHand from '~icons/hugeicons/hand'
import IconText from '~icons/hugeicons/type'
import IconArrow from '~icons/hugeicons/arrow-up-right-01'
import IconPolygon from '~icons/hugeicons/triangle'
import IconFrame from '~icons/hugeicons/frame'
import IconStar from '~icons/hugeicons/star'
import IconSelect from '~icons/hugeicons/mouse-pointer'
import IconLine from '~icons/hugeicons/minus'
import IconScale from '~icons/hugeicons/resize-02'
import IconEllipse from '~icons/hugeicons/circle'
import IconPen from '~icons/hugeicons/pen-tool-01'
import IconShapeBuilder from '~icons/hugeicons/shapes'
import IconRectangle from '~icons/hugeicons/square'
import IconVariableWidth from '~icons/hugeicons/paint-brush-02'
import IconPencil from '~icons/hugeicons/pencil'
import IconSection from '~icons/hugeicons/layout-grid'

import type { Tool } from '@kalka/core/editor'

/** How each tool looks in the toolbar. */
export const toolIcons: Readonly<Record<Tool, Component>> = {
  SELECT: IconSelect,
  HAND: IconHand,
  SCALE: IconScale,
  FRAME: IconFrame,
  SECTION: IconSection,
  TEXT: IconText,
  RECTANGLE: IconRectangle,
  ELLIPSE: IconEllipse,
  POLYGON: IconPolygon,
  STAR: IconStar,
  LINE: IconLine,
  ARROW: IconArrow,
  PEN: IconPen,
  PENCIL: IconPencil,
  SHAPE_BUILDER: IconShapeBuilder,
  VARIABLE_WIDTH: IconVariableWidth
}
