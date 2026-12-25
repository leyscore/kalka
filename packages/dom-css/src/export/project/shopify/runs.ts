import { uniq } from 'es-toolkit/array'

import { childLists, everyNode, isBlank, plainValue } from '../nodes'
import type { ProjectComponent, ProjectNode, ProjectUse } from '../types'
import type { ThemeAssets } from './names'

export type Components = ReadonlyMap<string, ProjectComponent>

/** What the words of a prop are for, as far as someone who edits the page can tell. */
export type PropRole = 'words' | 'link' | 'image' | 'other'

const READ_OUT = new Set(['alt', 'title', 'placeholder', 'aria-label'])

/** What a component does with a prop, or has another component do with it. */
export function propRole(components: Components, component: string, prop: string): PropRole {
  for (const node of everyNode(components.get(component)?.tree ?? [])) {
    if (node.type === 'words' && node.prop === prop) return 'words'
    if (node.type !== 'element' && node.type !== 'use') continue
    const values = node.type === 'element' ? node.attributes : node.props
    for (const [name, value] of Object.entries(values)) {
      if (typeof value === 'string' || !('prop' in value) || value.prop !== prop) continue
      if (node.type === 'use') return propRole(components, node.component, name)
      if (READ_OUT.has(name)) return 'words'
      if (name === 'href') return 'link'
      return name === 'src' && node.tag === 'img' ? 'image' : 'other'
    }
  }
  return 'other'
}

/** The same component again and again, side by side, as blocks of a section can draw it. */
export interface Run {
  list: ProjectNode[]
  start: number
  end: number
  uses: ProjectUse[]
  /** What is between one and the next: nothing, a space, or a line break. */
  between: ProjectNode | null
}

const FEWEST_BLOCKS = 2
/** How many blocks Shopify allows in a section. */
const MOST_BLOCKS = 50

const textOf = (node: ProjectNode | null | undefined) => (node?.type === 'text' ? node.text : '')

/** The run that begins at a place of a list, one component and one kind of space all along. */
function runAt(list: ProjectNode[], start: number): Run | null {
  const first = list[start]
  if (first.type !== 'use') return null
  const uses = [first]
  const next = list.at(start + 1)
  const between = next && isBlank(next) ? next : null
  const step = between ? 2 : 1
  let at = start
  for (;;) {
    const use = list.at(at + step)
    if (use?.type !== 'use' || use.component !== first.component) break
    if (between && textOf(list[at + 1]) !== textOf(between)) break
    uses.push(use)
    at += step
  }
  return { list, start, end: at + 1, uses, between }
}

/** Whether a merchant could give each use all that it is given, in fields. */
function isEditable(
  { uses, list, end, between }: Run,
  components: Components,
  assets: ThemeAssets
) {
  const [{ component }] = uses
  const known = components.get(component)
  const props = uniq(uses.flatMap((use) => Object.keys(use.props)))
  // A space goes after each block, the last one too, where one more must not show.
  if (between && end < list.length && !isBlank(list[end])) return false
  if (!known || props.length === 0) return false
  if (uses.some(({ content }) => Object.values(content).some((nodes) => nodes.length > 0)))
    return false
  return props.every((name) => {
    const type = known.props.find((prop) => prop.name === name)?.type
    const role = propRole(components, component, name)
    if (type === 'text' && role !== 'words' && role !== 'link') return false
    return uses.every(({ props: given }) => {
      if (!(name in given)) return true
      const value = plainValue(given[name])
      return value !== undefined && value === value.trim() && !assets.isUsedIn(value)
    })
  })
}

/** The longest run in some markup that can become the blocks of its section. */
export function findRun(
  nodes: ProjectNode[],
  components: Components,
  assets: ThemeAssets
): Run | null {
  let longest: Run | null = null
  const visit = (list: ProjectNode[]) => {
    for (let at = 0; at < list.length; at++) {
      const run = runAt(list, at)
      if (run) at = run.end - 1
      const count = run?.uses.length ?? 0
      const isLongest = count > (longest?.uses.length ?? FEWEST_BLOCKS - 1) && count <= MOST_BLOCKS
      if (run && isLongest && isEditable(run, components, assets)) longest = run
    }
    for (const node of list) if (!keepsSpaces(node)) childLists(node).forEach(visit)
  }
  visit(nodes)
  return longest
}

const keepsSpaces = (node: ProjectNode) => node.type === 'element' && node.keepsSpaces === true
