import type { CharacterStyleOverride, SceneNode } from '@kalka/scene-graph'
import { resolveNodeTextDirection } from '@kalka/scene-graph/text-direction'

import type { SVGDrawing } from './drawing'
import { svg, type SVGAttrs, type SVGNode } from './node'
import { paintValue } from './paint'
import { round } from './paths'

const DECORATIONS: Partial<Record<SceneNode['textDecoration'], string>> = {
  UNDERLINE: 'underline',
  STRIKETHROUGH: 'line-through'
}

/** Where a text's lines are held, as a share of its width, and the `text-anchor` that says so. */
function anchorOf({ textAlignHorizontal: align }: SceneNode, rightToLeft: boolean) {
  if (align === 'CENTER') return { share: 0.5, anchor: 'middle' }
  // `end` is where a line's reading ends, so it is the left edge of right-to-left text.
  const end = rightToLeft ? 'LEFT' : 'RIGHT'
  return align === end ? { share: 1, anchor: 'end' } : { share: 0, anchor: undefined }
}

const spacing = (letterSpacing: number | undefined) =>
  letterSpacing ? round(letterSpacing) : undefined

function spanAttrs(style: CharacterStyleOverride, drawing: SVGDrawing): SVGAttrs {
  const fill = style.fills?.find(({ visible, type }) => visible && type === 'SOLID')
  return {
    'font-family': style.fontFamily || undefined,
    'font-size': style.fontSize || undefined,
    'font-weight': style.fontWeight || undefined,
    'font-style': style.italic ? 'italic' : undefined,
    'letter-spacing': spacing(style.letterSpacing),
    'text-decoration': style.textDecoration && DECORATIONS[style.textDecoration],
    fill: fill && drawing.color(fill.color, fill.opacity)
  }
}

/** The text split at its style runs, with what no run covers left in the layer's own style. */
function spans({ text, styleRuns }: SceneNode, drawing: SVGDrawing): Array<SVGNode | string> {
  const content: Array<SVGNode | string> = []
  let written = 0
  for (const { start, length, style } of styleRuns.toSorted((a, b) => a.start - b.start)) {
    const from = Math.max(start, written)
    const to = Math.min(start + length, text.length)
    if (to <= from) continue
    if (from > written) content.push(text.slice(written, from))
    content.push(svg('tspan', spanAttrs(style, drawing), text.slice(from, to)))
    written = to
  }
  if (written < text.length) content.push(text.slice(written))
  return content
}

/** A text layer as `<text>`, its first baseline a font size below the layer's top. */
export function textElement(node: SceneNode, drawing: SVGDrawing): SVGNode {
  const { fontSize, fontWeight } = node
  const rightToLeft = resolveNodeTextDirection(node) === 'RTL'
  const { share, anchor } = anchorOf(node, rightToLeft)
  const fill = node.fills.find(({ visible }) => visible)
  const attrs: SVGAttrs = {
    x: round(node.width * share),
    y: fontSize || 14,
    'font-family': node.fontFamily || undefined,
    'font-size': fontSize || undefined,
    'font-weight': fontWeight === 400 ? undefined : fontWeight,
    'font-style': node.italic ? 'italic' : undefined,
    fill: fill && paintValue(fill, node, drawing),
    direction: rightToLeft ? 'rtl' : undefined,
    'text-anchor': anchor,
    'text-decoration': DECORATIONS[node.textDecoration],
    'letter-spacing': spacing(node.letterSpacing)
  }
  const content = node.styleRuns.length > 0 ? spans(node, drawing) : [node.text]
  return svg('text', attrs, ...content)
}
