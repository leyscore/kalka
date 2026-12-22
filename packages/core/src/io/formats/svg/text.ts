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

/** The text split among its style runs, each taking the characters after the one before it. */
function spans({ text, styleRuns }: SceneNode, drawing: SVGDrawing): SVGNode[] {
  let taken = 0
  return styleRuns.map(({ length, style }) => {
    const characters = text.slice(taken, taken + length)
    taken += length
    return svg('tspan', spanAttrs(style, drawing), characters)
  })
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
