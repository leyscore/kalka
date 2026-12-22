import type { Element, Node } from '@xmldom/xmldom'

import type { SVGTextPiece, SVGTextRun } from '#core/icons/types'

import { elementIdOf, isElement, tagOf } from './dom'
import { numberIn, numberOf, opacityIn, paintIn, styleOf, type SVGStyle } from './style'

/** In pixels, for text that sets no size. Browsers would take 16. */
const DEFAULT_FONT_SIZE = 12
/** Names that stand for whichever font a system has, such as `serif` or `ui-monospace`. */
const GENERIC_FAMILY = /^(?:(?:ui-)?(?:sans-)?serif|(?:ui-)?monospace|cursive|fantasy|system-ui)$/i
const WEIGHTS = new Map([
  ['lighter', 300],
  ['bold', 700],
  ['bolder', 700]
])

function namedFamily(list: string): string | null {
  const families = list.split(',').map((family) => family.trim().replace(/^['"]|['"]$/g, ''))
  return families.find((family) => family && !GENERIC_FAMILY.test(family)) ?? null
}

function decorationIn(text: string): SVGTextRun['textDecoration'] {
  if (/underline/i.test(text)) return 'UNDERLINE'
  return /line-through/i.test(text) ? 'STRIKETHROUGH' : 'NONE'
}

function runOf(text: string, style: SVGStyle): SVGTextRun {
  const size = numberIn(style['font-size'], 0)
  const weight = style['font-weight'].trim().toLowerCase()
  return {
    text,
    fill: paintIn(style.fill),
    fillOpacity: opacityIn(style['fill-opacity']),
    fontFamily: namedFamily(style['font-family']),
    fontSize: size > 0 ? size : DEFAULT_FONT_SIZE,
    fontWeight: WEIGHTS.get(weight) ?? numberIn(weight, 400),
    italic: /italic|oblique/i.test(style['font-style']),
    letterSpacing: numberIn(style['letter-spacing'], 0),
    textDecoration: decorationIn(style['text-decoration'])
  }
}

function anchorIn(style: SVGStyle): SVGTextPiece['anchor'] {
  const anchor = style['text-anchor'].trim()
  return anchor === 'middle' || anchor === 'end' ? anchor : 'start'
}

/** Makes each stretch of white space one space, and drops those at the ends, as SVG does. */
function collapseSpaces(runs: SVGTextRun[]): SVGTextRun[] {
  const kept: SVGTextRun[] = []
  for (const run of runs) {
    const joinsSpace = kept.at(-1)?.text.endsWith(' ') ?? true
    const text = run.text.replace(/\s+/g, ' ').slice(joinsSpace && /^\s/.test(run.text) ? 1 : 0)
    if (text) kept.push({ ...run, text })
  }
  const last = kept.pop()
  if (!last) return kept
  const text = last.text.trimEnd()
  return text ? [...kept, { ...last, text }] : kept
}

/**
 * The text of a `<text>` element, cut where a `<tspan>` moves to a new position. A `dx` alone
 * shifts from where the text so far ends, which only layout knows, so it does not cut.
 */
export function textPieces(text: Element, style: SVGStyle): SVGTextPiece[] {
  const start = { x: numberOf(text, 'x'), y: numberOf(text, 'y') }
  const pieces: SVGTextPiece[] = [{ ...start, anchor: anchorIn(style), runs: [] }]

  const read = (parent: Node, inherited: SVGStyle): void => {
    for (const child of parent.childNodes) {
      const piece = pieces[pieces.length - 1]
      if (child.nodeType === child.TEXT_NODE || child.nodeType === child.CDATA_SECTION_NODE)
        piece.runs.push(runOf(child.nodeValue ?? '', inherited))
      if (!isElement(child) || tagOf(child) !== 'tspan') continue

      const own = styleOf(child, inherited)
      if (['x', 'y', 'dy'].some((name) => child.hasAttribute(name))) {
        const x = numberOf(child, 'dx') + piece.x
        const y = numberOf(child, 'dy') + piece.y
        pieces.push({
          x: child.hasAttribute('x') ? numberOf(child, 'x') : x,
          y: child.hasAttribute('y') ? numberOf(child, 'y') : y,
          anchor: anchorIn(own),
          runs: [],
          element: elementIdOf(child)
        })
      }
      read(child, own)
    }
  }
  read(text, style)

  return pieces.flatMap((piece) => {
    const runs = collapseSpaces(piece.runs)
    return runs.length > 0 ? { ...piece, runs } : []
  })
}
