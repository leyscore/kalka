import { groupBy } from 'es-toolkit/array'

import type { ComponentNames } from './names'
import { namingClass } from './names'
import { childLists, countElements, everyNode, plainValue } from './nodes'
import { replacePlaces, type Place } from './places'
import type { ProjectComponent, ProjectElement, ProjectNode } from './types'
import { unify, type Unified } from './unify'

/** How often something is drawn, and of how many elements, for it to be worth a file. */
const FEWEST_USES = 3
const FEWEST_ELEMENTS = 3
/** Beyond this, a use says no more clearly what it draws than the markup did. */
const MOST_PROPS = 8
const MOST_CONTENTS = 2

/** Tags that a table or a list cannot be read without, and drawings, which are one picture. */
const NOT_A_PART = new Set(['tr', 'td', 'th', 'thead', 'tbody', 'option', 'svg', 'br', 'script'])

interface RepeatedPlace extends Place {
  node: ProjectElement
  /** How many elements are inside each other in it. */
  height: number
}

/** What tells one kind of element from another: its tag, and the class that names it. */
const kindOf = (element: ProjectElement) =>
  `${element.tag} ${namingClass(element) ?? plainValue(element.attributes.class) ?? ''}`

/** The elements that lists hold beside others of their kind, and how high the lists are. */
function collect(list: ProjectNode[], found: RepeatedPlace[]): number {
  const here: RepeatedPlace[] = []
  let highest = 0
  for (const node of list) {
    const isDrawing = node.type === 'element' && node.tag === 'svg'
    const inner = isDrawing ? [] : childLists(node)
    const height = Math.max(0, ...inner.map((children) => collect(children, found)))
    if (node.type === 'element' && !NOT_A_PART.has(node.tag)) here.push({ list, node, height })
    if (node.type !== 'text') highest = Math.max(highest, height + 1)
  }
  for (const alike of Object.values(groupBy(here, ({ node }) => kindOf(node))))
    if (alike.length > 1) found.push(...alike)
  return highest
}

/** Whether a component leaves enough of its markup to itself, and asks for little. */
function isWorthIt({ tree, props }: Unified): boolean {
  const contents = props.filter(({ type }) => type === 'content').length
  return (
    countElements([tree]) >= FEWEST_ELEMENTS &&
    props.length <= MOST_PROPS &&
    contents <= MOST_CONTENTS
  )
}

/**
 * Finds what the pages draw again and again, such as the cards of a grid, and writes each as a
 * component that draws every one of them as it was.
 */
export function repeatedComponents(
  pages: readonly ProjectNode[][],
  names: ComponentNames
): ProjectComponent[] {
  const found: RepeatedPlace[] = []
  for (const content of pages) collect(content, found)
  const kinds = Object.values(groupBy(found, ({ node }) => kindOf(node)))
  const height = (places: RepeatedPlace[]) => Math.max(...places.map((place) => place.height))
  const components: ProjectComponent[] = []
  for (const places of kinds.toSorted((a, b) => height(a) - height(b))) {
    if (places.length < FEWEST_USES) continue
    // One of the kind inside another is drawn by it already.
    const inner = new Set(places.flatMap(({ node }) => [...everyNode(node.children)]))
    const outer = places.filter(({ node }) => !inner.has(node))
    const unified = outer.length >= FEWEST_USES ? unify(outer) : null
    if (!unified || !isWorthIt(unified)) continue
    const name = names.claimFor(outer[0].node)
    components.push({ name, props: unified.props, tree: [unified.tree] })
    replacePlaces(outer, name, unified)
  }
  return components
}

/** How many elements a part of a page has for it to get a file of its own. */
const SECTION_ELEMENTS = 8

const SECTIONS = new Set(['header', 'nav', 'section', 'article', 'aside', 'footer', 'div', 'form'])

/** Whether a part of a page is large enough to be a section of its own. */
export const isSection = (node: ProjectNode): boolean =>
  node.type === 'element' && SECTIONS.has(node.tag) && countElements([node]) >= SECTION_ELEMENTS

/** Cuts a page into its sections, a component each, so its file reads as an outline. */
export function sectionComponents(content: ProjectNode[], names: ComponentNames) {
  const components: ProjectComponent[] = []
  const elements = content.filter((node) => node.type === 'element')
  const [only] = elements
  // A `<main>` or a wrapper around everything is not a section, and holds them.
  if (elements.length === 1 && content.every((node) => node === only || node.type === 'text')) {
    components.push(...sectionComponents(only.children, names))
    return components
  }
  for (const [at, node] of content.entries()) {
    if (node.type !== 'element') continue
    if (node.tag === 'main') components.push(...sectionComponents(node.children, names))
    if (!isSection(node)) continue
    const name = names.claimFor(node)
    components.push({ name, props: [], tree: [node] })
    content[at] = { type: 'use', component: name, props: {}, content: {} }
  }
  return components
}
