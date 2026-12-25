import type { Component } from 'vue'
import IconArrow from '~icons/hugeicons/arrow-up-right-01'
import IconEllipse from '~icons/hugeicons/circle'
import IconConnect from '~icons/hugeicons/flow-connection'
import IconFrame from '~icons/hugeicons/frame'
import IconHand from '~icons/hugeicons/hand'
import IconSection from '~icons/hugeicons/layout-grid'
import IconLine from '~icons/hugeicons/minus'
import IconSelect from '~icons/hugeicons/mouse-pointer-01'
import IconVariableWidth from '~icons/hugeicons/paint-brush-02'
import IconPen from '~icons/hugeicons/pen-tool-03'
import IconPencil from '~icons/hugeicons/pencil'
import IconScale from '~icons/hugeicons/resize-02'
import IconShapeBuilder from '~icons/hugeicons/shapes'
import IconRectangle from '~icons/hugeicons/square'
import IconStar from '~icons/hugeicons/star'
import IconPolygon from '~icons/hugeicons/triangle'
import IconText from '~icons/hugeicons/type'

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
  VARIABLE_WIDTH: IconVariableWidth,
  CONNECT: IconConnect
}
