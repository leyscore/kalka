import { isEqual, omit } from 'es-toolkit'

import { characterStyleToCSS } from '@kalka/dom-css/export'
import type { CharacterStyleOverride, Fill, SceneNode } from '@kalka/scene-graph'
import { isGradientFill } from '@kalka/scene-graph/gradient'
import Matrix from '@kalka/scene-graph/matrix'

import { renderSVGNode, svg, type SVGNode } from '#core/io/formats/svg/node'

import { paintWith, type DrawingTarget } from './paint'

const ANCHORS: Readonly<Record<string, string>> = { CENTER: 'middle', RIGHT: 'end' }
const DECORATIONS: Readonly<Record<string, string>> = {
  UNDERLINE: 'underline',
  STRIKETHROUGH: 'line-through'
}

/** Text in an SVG goes on one line, whatever is typed. */
const oneLine = (text: string) => text.replaceAll(/\s*\n\s*/g, ' ')

/** The words of a text, those of each style run in a `<tspan>`, its paint as `paintOf` writes it. */
function spans(
  { text, styleRuns }: SceneNode,
  length: (pixels: number) => string,
  paintOf: (fill: Fill) => string | null
): (SVGNode | string)[] {
  const cuts = new Set([0, text.length])
  for (const { start, length } of styleRuns) cuts.add(start).add(start + length)
  const at = [...cuts].sort((a, b) => a - b)
  return at.slice(0, -1).map((start, index) => {
    const words = oneLine(text.slice(start, at[index + 1]))
    const runs = styleRuns.filter((run) => run.start <= start && start < run.start + run.length)
    const run: CharacterStyleOverride = Object.assign({}, ...runs.map((run) => run.style))
    const fill = run.fills?.findLast(({ visible }) => visible)
    const said = characterStyleToCSS(fill && isGradientFill(fill.type) ? omit(run, ['fills']) : run)
    const paint = 'color' in said ? said.color : fill && paintOf(fill)
    const css = Object.entries({ ...omit(said, ['color']), ...(paint && { fill: paint }) })
      .map(([name, value]) => {
        const isLength = value.endsWith('px')
        return `${name}:${isLength ? `${length(Number.parseFloat(value))}px` : value}`
      })
      .join(';')
    return css ? svg('tspan', { style: css }, words) : words
  })
}

/** Writes the words of a text of an SVG, and the type they are set in. */
export function writeSVGWords(
  target: DrawingTarget,
  id: number,
  was: SceneNode,
  now: SceneNode
): void {
  const { code, source } = target
  const [xx, , , xy] = Matrix.multiply(code.around(id), code.ownMatrix(id))
  const length = (pixels: number) => String(code.round(pixels / (Math.hypot(xx, xy) || 1)))
  if (!isEqual(was.styleRuns, now.styleRuns) && now.styleRuns.length > 0) {
    const text = renderSVGNode(
      svg('text', {}, ...spans(now, length, (fill) => paintWith(target, now, fill)))
    )
    const html = text.replace(/^<text>|<\/text>$/g, '')
    source.edit({ op: 'content', id, html })
  } else if (was.text !== now.text)
    source.edit({ op: 'retype', id, was: was.text, value: oneLine(now.text) })

  if (source.element(id)?.text !== undefined) return
  if (was.fontSize !== now.fontSize) code.present(id, 'font-size', length(now.fontSize))
  if (was.fontFamily !== now.fontFamily) code.present(id, 'font-family', now.fontFamily)
  if (was.fontWeight !== now.fontWeight) code.present(id, 'font-weight', String(now.fontWeight))
  if (was.italic !== now.italic) code.present(id, 'font-style', now.italic ? 'italic' : 'normal')
  if (was.letterSpacing !== now.letterSpacing)
    code.present(id, 'letter-spacing', length(now.letterSpacing))
  if (was.textDecoration !== now.textDecoration)
    code.present(id, 'text-decoration', DECORATIONS[now.textDecoration] ?? 'none')
  if (was.textAlignHorizontal !== now.textAlignHorizontal)
    code.present(id, 'text-anchor', ANCHORS[now.textAlignHorizontal] ?? 'start')
}
