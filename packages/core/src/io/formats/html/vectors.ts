import type { DesignElement, DesignNode, VectorElementRenderer } from '@kalka/dom-css/export'
import {
  isIconModified,
  readIcon,
  readIconTint,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import { iconColor } from '#core/icons/render'
import type { BooleanPathResolver } from '#core/io/formats/svg/drawing'
import { renderNodeSVGElement } from '#core/io/formats/svg/export'
import type { SVGNode } from '#core/io/formats/svg/node'

import { pathTextElement } from './path-text'

/** The SVG export's element as the HTML export writes one, every attribute as text. */
function asDesignElement({ tag, attrs, children }: SVGNode): DesignElement {
  const written: Record<string, string> = {}
  for (const [name, value] of Object.entries(attrs)) written[name] = String(value)
  return {
    type: 'element',
    tagName: tag,
    attrs: written,
    children: children.map((child): DesignNode =>
      typeof child === 'string' ? { type: 'text', text: child } : asDesignElement(child)
    )
  }
}

/**
 * What every def id of a layer's drawing starts with. Letters, digits, and `-` of the layer id
 * stay, and anything else, `_` included, becomes `_<code point>_`, so no two layers share one:
 * `a:b` and `a-b` never meet.
 */
function defIdPrefix(layerId: string): string {
  let prefix = ''
  for (const char of layerId) {
    prefix += /[A-Za-z0-9-]/.test(char) ? char : `_${char.codePointAt(0)?.toString(16) ?? ''}_`
  }
  return `${prefix}-`
}

/** How a drawing sits in its layer's box. */
function drawingStyle({ width, height }: SceneNode): Record<string, string> {
  // Inline, a drawing shorter than a line of text, such as a horizontal line, would drop to the
  // text's baseline. Strokes and shadows reach past the box, where an SVG clips them.
  const style: Record<string, string> = { display: 'block', overflow: 'visible' }
  // An SVG with no width or height draws nothing, so a line's drawing is a pixel thick. The
  // margin gives that pixel back to the layout.
  if (width < 1) style['margin-right'] = '-1px'
  if (height < 1) style['margin-bottom'] = '-1px'
  return style
}

/** Marks an icon's drawing with its color, and with its name while its paths are the named ones. */
function markIcon(graph: SceneGraph, node: SceneNode, name: string, drawing: DesignElement): void {
  const color = iconColor(graph, node)
  if (color) drawing.inlineStyle = { ...drawing.inlineStyle, color: colorToHex(color) }
  if (!isIconModified(graph, node)) drawing.attrs = { ...drawing.attrs, 'data-icon': name }
}

/**
 * Draws vector layers and icons in HTML exports as inline SVG, through the SVG export, so paths,
 * gradients, and shadows look the same in both. An icon's tinted paths take `currentColor`, so a
 * page recolors it with CSS `color`. A boolean operation draws the outline `booleanPath` computes
 * for it, or else the geometry its file saved. Text on a path is drawn as text.
 */
export function createVectorElement({
  booleanPath
}: { booleanPath?: BooleanPathResolver } = {}): VectorElementRenderer {
  return (graph, node) => {
    if (node.type === 'TEXT') return pathTextElement(node)
    const icon = readIcon(node)
    const svg = renderNodeSVGElement(graph, node, {
      idPrefix: defIdPrefix(node.id),
      colorSpace: graph.documentColorSpace,
      tint: icon ? readIconTint : undefined,
      booleanPath
    })
    if (!svg) return null

    const drawing = { ...asDesignElement(svg), inlineStyle: drawingStyle(node) }
    if (icon) markIcon(graph, node, icon.name, drawing)
    return drawing
  }
}

export const vectorElement: VectorElementRenderer = createVectorElement()
