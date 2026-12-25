import { uniq } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type { ComponentNames } from './names'
import { countElements, isBlank } from './nodes'
import {
  CHILDREN,
  type ProjectComponent,
  type ProjectElement,
  type ProjectNode,
  type ProjectProp,
  type ProjectValue
} from './types'
import { unify, type Sample } from './unify'

/** The choice that says which page something is around. */
const PAGE = 'page'

/** A page being put together. */
export interface DraftPage {
  slug: string
  content: ProjectNode[]
}

/** What the pages have around what is their own. */
export interface Shell {
  tree: ProjectNode[]
  components: ProjectComponent[]
  /** What stays of each page. */
  contents: ProjectNode[][]
  usesPage: boolean
}

/** Parts of a page that are known by their tag, whatever their class. */
const PART_NAMES: Partial<Record<string, string>> = {
  header: 'Header',
  footer: 'Footer',
  nav: 'Navigation',
  aside: 'Sidebar'
}

/** How many wrappers around whole pages are looked into. */
const MOST_WRAPPERS = 4

/** Finds what all pages begin and end with. */
class ShellReader {
  readonly components: ProjectComponent[] = []
  usesPage = false

  constructor(
    private readonly slugs: readonly string[],
    private readonly names: ComponentNames
  ) {}

  /** One node for the same place of every page, following only which page it is. */
  #same(nodes: readonly (ProjectNode | undefined)[]): ProjectNode | null {
    const samples = nodes.map((node, at): Sample | null =>
      node ? { node, choices: { [PAGE]: this.slugs[at] } } : null
    )
    if (samples.includes(null)) return null
    const present = samples.filter((sample) => sample !== null)
    const unified = unify(present, { onlyChosen: true })
    if (!unified) return null
    const usesPage = unified.props.length > 0
    this.usesPage ||= usesPage
    return this.#asPart(unified.tree, unified.props)
  }

  /** A part worth a file of its own as a component; anything else as it is. */
  #asPart(tree: ProjectNode, props: ProjectProp[]): ProjectNode {
    if (tree.type !== 'element' || tree.tag === 'script' || countElements([tree]) < 2) return tree
    const known = PART_NAMES[tree.tag]
    const name = known ? this.names.claim(known) : this.names.claimFor(tree)
    this.components.push({ name, props, tree: [tree] })
    const given: Record<string, ProjectValue> = props.length > 0 ? { [PAGE]: { prop: PAGE } } : {}
    return { type: 'use', component: name, props: given, content: {} }
  }

  read(contents: readonly ProjectNode[][], wrappers = 0): Omit<Shell, 'components' | 'usesPage'> {
    const before = this.#edge(contents)
    const rest = contents.map((content) => content.slice(before.length))
    const reversed = rest.map((content) => content.toReversed())
    const after = this.#edge(reversed).toReversed()
    const own = rest.map((content) => content.slice(0, content.length - after.length))
    const inside = this.#wrapped(own, wrappers) ?? {
      tree: [{ type: 'content' as const, prop: CHILDREN }],
      contents: own
    }
    return { tree: [...before, ...inside.tree, ...after], contents: inside.contents }
  }

  /** What every list begins with, up to where they part. */
  #edge(contents: readonly ProjectNode[][]): ProjectNode[] {
    const shared: ProjectNode[] = []
    for (;;) {
      const node = this.#same(contents.map((content) => content.at(shared.length)))
      if (!node) return shared
      shared.push(node)
    }
  }

  /** What pages that are each one element share inside it, when they do. */
  #wrapped(contents: readonly ProjectNode[][], wrappers: number) {
    if (wrappers === MOST_WRAPPERS) return null
    const roots: ProjectElement[] = []
    for (const content of contents) {
      const shown = content.filter((node) => !isBlank(node))
      const root = shown.at(0)
      if (shown.length > 1 || root?.type !== 'element') return null
      roots.push(root)
    }
    const empty = roots.map((root): ProjectElement => ({ ...root, children: [] }))
    const wrapper = this.#same(empty)
    if (wrapper?.type !== 'element') return null
    const inside = this.read(
      roots.map(({ children }) => children),
      wrappers + 1
    )
    if (inside.tree.every((node) => node.type === 'content' || isBlank(node))) return null
    return { tree: [{ ...wrapper, children: inside.tree }], contents: inside.contents }
  }
}

/**
 * Takes what all pages have around their own content, such as their header and footer, for the
 * layout to say once. What differs only in how it looks on each page, such as the link to the
 * page itself, follows which page it is.
 */
export function readShell(pages: readonly DraftPage[], names: ComponentNames): Shell {
  const contents = pages.map(({ content }) => content)
  if (pages.length < 2)
    return {
      tree: [{ type: 'content', prop: CHILDREN }],
      components: [],
      contents,
      usesPage: false
    }
  const reader = new ShellReader(
    pages.map(({ slug }) => slug),
    names
  )
  const shell = reader.read(contents)
  return { ...shell, components: reader.components, usesPage: reader.usesPage }
}

/** Attributes for the layout to give `<html>` or `<body>`, by page where pages differ. */
export function sharedAttributes(
  pages: readonly { slug: string; attributes: Record<string, string> }[]
): { attributes: Record<string, ProjectValue>; usesPage: boolean } {
  const names = uniq(pages.flatMap(({ attributes }) => Object.keys(attributes)))
  let usesPage = false
  const attributes = names.map((name): [string, ProjectValue] => {
    const values = pages.map((page) => new Map(Object.entries(page.attributes)).get(name) ?? null)
    const [first] = values
    if (first !== null && values.every((value) => value === first)) return [name, first]
    usesPage = true
    return [name, { by: PAGE, values: new Map(pages.map(({ slug }, at) => [slug, values[at]])) }]
  })
  return { attributes: Object.fromEntries(attributes), usesPage }
}

/** What the heads of all pages have, for the layout, and what is left to each. */
export function shareHeads(heads: readonly ProjectNode[][]): {
  shared: ProjectNode[]
  own: ProjectNode[][]
} {
  const has = (head: readonly ProjectNode[], node: ProjectNode) =>
    head.some((other) => isEqual(other, node))
  const [first = []] = heads
  const shared = first.filter((node) => !isBlank(node) && heads.every((head) => has(head, node)))
  return {
    shared,
    own: heads.map((head) => head.filter((node) => !isBlank(node) && !has(shared, node)))
  }
}
