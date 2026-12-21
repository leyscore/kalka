import { WHITE, type Color } from '@kalka/scene-graph'
import { compositeOver, readableForeground } from '@kalka/scene-graph/color'

/** The color a label is readable in over `background`, which may let the page show through. */
export const canvasLabelForeground = (background: Color, page: Color = WHITE): Color =>
  readableForeground(compositeOver(background, page))
