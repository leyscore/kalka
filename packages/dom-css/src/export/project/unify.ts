import { countBy, uniq } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import { isFlag } from '../markup-text'
import { PropNames } from './names'
import {
  CHILDREN,
  type ProjectElement,
  type ProjectNode,
  type ProjectProp,
  type ProjectUse,
  type ProjectValue
} from './types'

/** What is known of one of the places that are to become one component. */
export interface Sample {
  node: ProjectNode
  /** What it is among a few known values, such as its variant or its page, by name. */
  choices?: Readonly<Record<string, string>>
  /** Words it was given under a name. */
  words?: Readonly<Record<string, string>>
}

export interface UnifyRules {
  /** Whether only attributes may differ, and only by a choice. */
  onlyChosen?: boolean
}

export interface Unified {
  tree: ProjectNode
  props: ProjectProp[]
  /** What each sample gives the component to draw as it did. */
  uses: Pick<ProjectUse, 'props' | 'content'>[]
}

/** Samples that have too little in common to be drawn by one component. */
class NothingSharedError extends Error {
  override name = 'NothingSharedError'
}

/** Attributes that are about what an element says or leads to, and no part of a variant's look. */
const SAYS = new Set([
  'href',
  'src',
  'srcset',
  'alt',
  'id',
  'title',
  'value',
  'placeholder',
  'name'
])

/** With more looks than this for one place, such as one for each page, nothing is shared there. */
const MOST_LOOKS = 2

type Values = (string | null)[]

/** Makes one tree out of several, with a prop wherever they differ. */
class Unifier {
  readonly props: ProjectProp[] = []
  readonly uses: Unified['uses']
  readonly #names = new PropNames()
  /** The prop that already gives certain values, so that no other gives the same. */
  readonly #byValues = new Map<string, string>()

  constructor(
    private readonly samples: readonly Sample[],
    private readonly rules: UnifyRules
  ) {
    this.uses = samples.map(() => ({ props: {}, content: {} }))
  }

  node(nodes: readonly ProjectNode[], parent: ProjectElement | null): ProjectNode {
    const [first] = nodes
    if (nodes.every((node) => isEqual(node, first)) && !this.#mayName(first)) return first
    if (first.type === 'element') return this.#element(sameKind(nodes, first), parent === null)
    if (first.type === 'use') return this.#use(sameKind(nodes, first))
    if (first.type !== 'text' || this.rules.onlyChosen) throw new NothingSharedError()
    const words = sameKind(nodes, first).map(({ text }) => text)
    return { type: 'words', prop: this.#textProp(words, this.#names.words(parent)) }
  }

  /** Whether a node says words that a sample was given under a name, so they are a prop at once. */
  #mayName(node: ProjectNode): boolean {
    const given = Object.values(this.samples[0].words ?? {})
    if (given.length === 0) return false
    return node.type === 'text' ? given.includes(node.text) : node.type !== 'comment'
  }

  #element(elements: readonly ProjectElement[], isRoot: boolean): ProjectElement {
    const [first] = elements
    if (elements.some(({ tag }) => tag !== first.tag)) throw new NothingSharedError()
    const names = uniq(elements.flatMap(({ attributes }) => Object.keys(attributes)))
    const attributes = names.map((name) => {
      const values = elements.map((element) => element.attributes[name] ?? null)
      const named = () => this.#names.attribute(first, name, isRoot)
      return [name, this.#value(values, name, named)]
    })
    return {
      ...first,
      attributes: Object.fromEntries(attributes),
      children: this.#children(
        elements.map(({ children }) => children),
        first
      )
    }
  }

  #use(uses: readonly ProjectUse[]): ProjectUse {
    const [first] = uses
    if (uses.some(({ component }) => component !== first.component)) throw new NothingSharedError()
    const names = uniq(uses.flatMap(({ props }) => Object.keys(props)))
    const props = names.map((name) => {
      const values = uses.map((use) => use.props[name] ?? null)
      return [name, this.#value(values, '', () => name)]
    })
    const slots = uniq(uses.flatMap(({ content }) => Object.keys(content)))
    const content = slots.map((name) => [
      name,
      this.#children(
        uses.map((use) => use.content[name] ?? []),
        null
      )
    ])
    return { ...first, props: Object.fromEntries(props), content: Object.fromEntries(content) }
  }

  /** What several lists have in common, or a place for the markup of each. */
  #children(lists: readonly ProjectNode[][], parent: ProjectElement | null): ProjectNode[] {
    const [first] = lists
    if (lists.every((list) => isEqual(list, first)) && !first.some((node) => this.#mayName(node)))
      return first
    if (lists.every((list) => alike(list, first)))
      return first.map((_, at) =>
        this.node(
          lists.map((list) => list[at]),
          parent
        )
      )
    if (this.rules.onlyChosen) throw new NothingSharedError()
    const name = this.#names.content(parent)
    this.props.push({ name, type: 'content', optional: lists.some((list) => list.length === 0) })
    for (const [at, list] of lists.entries()) this.uses[at].content[name] = list
    return [{ type: 'content', prop: name }]
  }

  #value(
    values: readonly (ProjectValue | null)[],
    attribute: string,
    name: () => string
  ): ProjectValue {
    const [first] = values
    if (first !== null && values.every((value) => isEqual(value, first))) return first
    // A value that follows a prop of what is around it is of another component already.
    const words = values.map((value) => {
      if (value !== null && typeof value !== 'string') throw new NothingSharedError()
      return value
    })
    const says = SAYS.has(attribute) && !this.rules.onlyChosen
    const chosen = says ? undefined : this.#chosen(words)
    if (chosen) return chosen
    if (this.rules.onlyChosen) throw new NothingSharedError()
    return { prop: this.#textProp(words, name(), isFlag(attribute)) }
  }

  /** The values as what one of the samples' choices decides, if there is one that does. */
  #chosen(values: Values): ProjectValue | undefined {
    const [first] = this.samples
    for (const name of Object.keys(first.choices ?? {})) {
      const byChoice = new Map<string, string | null>()
      const follows = this.samples.every(({ choices }, at) => {
        const choice = choices?.[name]
        if (choice === undefined) return false
        const known = byChoice.get(choice)
        byChoice.set(choice, values[at])
        return known === undefined || known === values[at]
      })
      if (!follows) continue
      const looks = new Set(byChoice.values()).size
      if (this.rules.onlyChosen && looks > MOST_LOOKS) throw new NothingSharedError()
      const prop = this.#choiceProp(name, [...byChoice.keys()])
      return { by: prop, values: byChoice }
    }
    return undefined
  }

  #choiceProp(name: string, options: string[]): string {
    const key = `choice ${name}`
    const known = this.#byValues.get(key)
    if (known) return known
    const prop = this.#names.claim(name)
    this.#byValues.set(key, prop)
    this.props.push({ name: prop, type: 'choice', optional: false, options })
    for (const [at, { choices }] of this.samples.entries()) {
      const choice = choices?.[name]
      if (choice !== undefined) this.uses[at].props[prop] = choice
    }
    return prop
  }

  /** The prop that gives these words, which are null for a sample without any. */
  #textProp(values: Values, name: string, flag = false): string {
    const key = JSON.stringify([flag, values])
    const known = this.#byValues.get(key)
    if (known) return known
    const given = Object.keys(this.samples[0].words ?? {}).find((label) =>
      this.samples.every(({ words }, at) => words?.[label] === values[at])
    )
    const prop = this.#names.claim(given ?? name)
    this.#byValues.set(key, prop)
    this.props.push({
      name: prop,
      type: flag ? 'flag' : 'text',
      optional: flag || values.includes(null)
    })
    for (const [at, value] of values.entries())
      if (value !== null) this.uses[at].props[prop] = value
    return prop
  }
}

/** The nodes, all of the kind of the first. */
function sameKind<Node extends ProjectNode>(nodes: readonly ProjectNode[], first: Node): Node[] {
  return nodes.map((node) => {
    if (node.type !== first.type) throw new NothingSharedError()
    return node as Node
  })
}

/** Whether two lists hold the same kinds of nodes in the same order. */
function alike(list: readonly ProjectNode[], other: readonly ProjectNode[]): boolean {
  return (
    list.length === other.length &&
    list.every((node, at) => {
      const counterpart = other[at]
      if (node.type === 'element')
        return counterpart.type === 'element' && counterpart.tag === node.tag
      if (node.type === 'use')
        return counterpart.type === 'use' && counterpart.component === node.component
      // Words may differ, but not the spaces between elements.
      if (node.type !== 'text') return isEqual(node, counterpart)
      if (counterpart.type !== 'text') return false
      return node.text === counterpart.text || (hasWords(node.text) && hasWords(counterpart.text))
    })
  )
}

const hasWords = (text: string) => /\S/.test(text)

/** One tree for all of the samples, or null when they have too little in common. */
export function unify(samples: readonly Sample[], rules: UnifyRules = {}): Unified | null {
  const unifier = new Unifier(samples, rules)
  try {
    const tree = unifier.node(
      samples.map(({ node }) => node),
      null
    )
    return { tree, props: withChildren(unifier.props), uses: unifier.uses }
  } catch (error) {
    if (error instanceof NothingSharedError) return null
    throw error
  }
}

const withChildren = (props: ProjectProp[]) =>
  props.toSorted((a, b) => Number(a.name === CHILDREN) - Number(b.name === CHILDREN))

/** The value most of them have, which goes without saying which one asks for it. */
export function usualValue(values: ReadonlyMap<string, string | null>): string | null {
  const counts = Object.entries(countBy([...values.values()], (value) => JSON.stringify(value)))
  const [usual] = counts.toSorted(([, a], [, b]) => b - a)
  return JSON.parse(usual[0])
}
