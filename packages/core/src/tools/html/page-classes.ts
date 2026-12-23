import { compact } from 'es-toolkit'

import { parseStyleDeclarations } from '@kalka/dom-css/import'
import type { HTMLSource, HTMLState } from '@kalka/engine'
import {
  pageElement,
  writtenSource,
  type PageElement,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/**
 * The classes of a page kept as it was written: their rules are in its `<style>`, and what an
 * element has of its own is in its `style` attribute, where edits on the canvas are written.
 */

/** What a class says of the look of its elements. Where one is, and its size, stay its own. */
const LOOK =
  /^(?:-webkit-)?(?:background|border|outline|padding|font|text-|(?:color|fill|opacity|filter|backdrop-filter|mix-blend-mode|box-shadow|line-height|letter-spacing|gap|row-gap|column-gap|flex-direction|flex-wrap|justify-content|align-items|align-content)$|stroke)/

/** The last part of a selector is what it styles: `.a > .b` styles what has the class `b`. */
const COMBINED = /[\s>+~&]/
const CLASS = /\.((?:[\p{L}\p{N}_-]|\\.)+)/gu

type OwnStyle = Pick<HTMLState['declarations'][number], 'name' | 'value'>

const classesOf = (source: HTMLSource, element: number): string[] =>
  compact((source.element(element)?.attributes?.class ?? '').split(/\s+/))

function ownStyles(source: HTMLSource, element: number): OwnStyle[] {
  const said = parseStyleDeclarations(source.element(element)?.attributes?.style)
  return Object.entries(said).flatMap(([name, value]) => (LOOK.test(name) ? [{ name, value }] : []))
}

/**
 * The element of a page a layer stands for, with how many values it has over those of its
 * classes; null for a layer whose page says no class of it.
 */
export function pageClassValues(
  graph: SceneGraph,
  node: SceneNode
): { target: PageElement; own: number } | null {
  const target = pageElement(graph, node)
  if (!target || target.layer.id !== node.id) return null
  const source = writtenSource(target.artboard.written)
  if (!source || classesOf(source, target.element).length === 0) return null
  return { target, own: ownStyles(source, target.element).length }
}

/** The rules that say how every element of one of these classes looks at rest, the last winning. */
function classRules(source: HTMLSource, element: number, classes: readonly string[]): HTMLState[] {
  const rules = source.rules()
  return source.styles(element).filter(({ rule, parts, media, states, pseudo }) => {
    const { selector } = rules[rule]
    const named = Array.from(selector.matchAll(CLASS), ([, name]) => name.replaceAll('\\', ''))
    return (
      parts === 1 &&
      media.length === 0 &&
      states.length === 0 &&
      pseudo === null &&
      !COMBINED.test(selector.trim()) &&
      named.some((name) => classes.includes(name))
    )
  })
}

const isAbout = (said: string, name: string): boolean =>
  said === name || name.startsWith(`${said}-`) || said.startsWith(`${name}-`)

/** Writes one value in the rule of a class that says it, or else in the last one; false if refused. */
function writeInClass(source: HTMLSource, element: number, { name, value }: OwnStyle): boolean {
  const classes = classesOf(source, element)
  let rules = classRules(source, element, classes)
  if (rules.length === 0) {
    const last = source
      .rules()
      .findLastIndex(({ selector, around }) => around.length === 0 && !selector.startsWith('@'))
    const plain = classes.findLast((one) => /^[a-z_][\w-]*$/i.test(one))
    if (last === -1 || plain === undefined) return false
    if (source.edit({ op: 'add-rule', id: last, selector: `.${plain}`, name, value })) return false
    rules = classRules(source, element, classes)
  }
  const saying = rules.findLast(({ declarations }) =>
    declarations.some((said) => isAbout(said.name, name))
  )
  const rule = (saying ?? rules.at(-1))?.rule
  return (
    rule !== undefined && source.edit({ op: 'state', id: element, rule, name, value }) === undefined
  )
}

/** Takes away what an element has of its own, for what its classes say; false when refused. */
export function dropOwnStyles(source: HTMLSource, element: number): boolean {
  return ownStyles(source, element).every(
    ({ name }) => source.edit({ op: 'style', id: element, name, value: null }) === undefined
  )
}

/** Has every element of a class take what one of them has of its own; false when refused. */
export function moveStylesToClass(source: HTMLSource, element: number): boolean {
  const own = ownStyles(source, element)
  // The rule would have to insist over what the `style` attribute still says.
  return (
    dropOwnStyles(source, element) && own.every((style) => writeInClass(source, element, style))
  )
}
