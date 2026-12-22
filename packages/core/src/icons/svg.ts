import { iconToSVG } from '@iconify/utils'
import { DOMImplementation, type Element } from '@xmldom/xmldom'
import svgpath from 'svgpath'

import { parseSVGPath } from '@kalka/scene-graph/parse-path'
import type { Vector } from '@kalka/scene-graph/primitives'

import { parseSVGFragment } from '#core/io/formats/svg/document'

import { readSVG } from './svg/reader'
import { paintIn } from './svg/style'
import type { IconData, IconifyIconEntry, IconPath, IconPathInfo, SVGContent } from './types'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/** JSX props whose SVG attribute has another name. */
const ATTRIBUTE_OF_PROP = new Map([
  ['className', 'class'],
  ['xlinkHref', 'xlink:href'],
  ['fillRule', 'fill-rule'],
  ['strokeWidth', 'stroke-width'],
  ['strokeLinecap', 'stroke-linecap'],
  ['strokeLinejoin', 'stroke-linejoin']
])

/** An SVG element as JSX makes it. */
interface JSXElement {
  type: string
  props: Readonly<Record<string, unknown>>
  children: readonly (JSXElement | string)[]
}

/** The shapes and text of SVG markup, a whole document or the inside of one. */
export function extractSVGContent(markup: string): SVGContent {
  const root = parseSVGFragment(markup)?.documentElement
  return root ? readSVG(root) : { paths: [], texts: [] }
}

export function extractPaths(markup: string): IconPathInfo[] {
  return extractSVGContent(markup).paths
}

/** The shapes of an `<svg>` written in JSX, with the props it has. */
export function extractPathsFromElements(
  children: JSXElement['children'],
  props: JSXElement['props'] = {}
): IconPathInfo[] {
  const root = new DOMImplementation().createDocument(SVG_NAMESPACE, 'svg').documentElement
  const svg = root && appendJSX(root, { type: 'svg', props, children })
  return svg ? readSVG(root).paths : []
}

/** Adds an element with all that is in it, unless its name could not be one of an element. */
function appendJSX(parent: Element, { type, props, children }: JSXElement): Element | null {
  if (!/^[A-Za-z][\w:.-]*$/.test(type) || !parent.ownerDocument) return null
  const element = parent.ownerDocument.createElementNS(SVG_NAMESPACE, type)
  // Icon data in JSX can give a path as its `body`, which its `d` then replaces.
  const attributes = Object.entries(props)
  if (type === 'path' && typeof props.body === 'string') attributes.unshift(['d', props.body])
  for (const [prop, value] of attributes)
    if (typeof value === 'string' || typeof value === 'number')
      element.setAttribute(ATTRIBUTE_OF_PROP.get(prop) ?? prop, String(value))
  for (const child of children) if (typeof child === 'object') appendJSX(element, child)
  parent.appendChild(element)
  return element
}

/** An icon's paths at a size, both ways: one that is not square is stretched to it. */
export function buildIconData(
  entry: IconifyIconEntry,
  prefix: string,
  name: string,
  defaultWidth: number,
  defaultHeight: number,
  size: number
): IconData {
  const { width = defaultWidth, height = defaultHeight } = entry
  const { body, viewBox } = iconToSVG({ body: entry.body, width, height })
  const paths = scalePathInfos(extractPaths(body), size / viewBox[2], size / viewBox[3])
  return { prefix, name, width: size, height: size, paths }
}

/** Makes paths of what an SVG draws, each with its transform applied, and then scaled. */
export function scalePathInfos(
  drawn: readonly IconPathInfo[],
  scaleX: number,
  scaleY: number
): IconPath[] {
  return drawn.map((path) => {
    const [fill, stroke] = [paintIn(path.fill), paintIn(path.stroke)]
    const transform = paintIn(path.transform) ?? ''
    const outline = svgpath(path.d).transform(transform).scale(scaleX, scaleY).round(2).toString()
    return {
      // A stroke would also trace the closing edge of an open subpath in the fill region.
      vectorNetwork: parseSVGPath(outline, path.fillRule, {
        includeOpenRegions: fill !== null && stroke === null
      }),
      fill,
      stroke,
      strokeWidth: path.strokeWidth * leastScale(transform) * Math.min(scaleX, scaleY),
      strokeCap: path.strokeCap,
      strokeJoin: path.strokeJoin
    }
  })
}

/** How much a transform scales lengths, in the direction where it does so least. */
function leastScale(transform: string): number {
  if (!transform) return 1
  const corners: Vector[] = []
  svgpath('M0 0L1 0L0 1')
    .transform(transform)
    .iterate(([, x = 0, y = 0]) => {
      corners.push({ x, y })
    })
  const [origin, ...ends] = corners
  return Math.min(...ends.map(({ x, y }) => Math.hypot(x - origin.x, y - origin.y)))
}
