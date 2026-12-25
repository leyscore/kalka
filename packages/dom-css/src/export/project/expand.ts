import { mapValues } from 'es-toolkit/object'

import { isChosen } from './nodes'
import type { ProjectComponent, ProjectNode, ProjectUse, ProjectValue, SiteProject } from './types'
import { usualValue } from './unify'

/** What is given to the component that is being drawn. */
interface Given {
  props: Readonly<Record<string, ProjectValue | null>>
  content: Readonly<Record<string, ProjectNode[]>>
  /** What its content was given in. */
  outside: Given | null
}

/** A value with what its prop was given in its place, or null when it was given nothing. */
function given(value: ProjectValue, around: Given | null): ProjectValue | null {
  if (typeof value === 'string' || !around) return value
  if (!isChosen(value)) return around.props[value.prop] ?? null
  const choice = around.props[value.by] ?? null
  if (choice === null) return null
  if (typeof choice === 'string') return value.values.get(choice) ?? null
  if (!isChosen(choice)) return { by: choice.prop, values: value.values }
  const values = [...choice.values].map(([page, chosen]): [string, string | null] => [
    page,
    chosen === null ? null : (value.values.get(chosen) ?? null)
  ])
  return { by: choice.by, values: new Map(values) }
}

function givenAll(
  values: Readonly<Record<string, ProjectValue>>,
  around: Given | null
): Record<string, ProjectValue> {
  const all = Object.entries(values).map(([name, value]) => [name, given(value, around)] as const)
  return Object.fromEntries(
    all.filter((entry): entry is [string, ProjectValue] => entry[1] !== null)
  )
}

/** The words a prop gives; where they follow the page, those of most pages. */
function wordsOf(value: ProjectValue | null | undefined): string {
  if (typeof value === 'string') return value
  return value && isChosen(value) ? (usualValue(value.values) ?? '') : ''
}

/**
 * Markup with every component drawn out, for a framework that has none. What is left in it is
 * elements, words, comments, the uses that `keep` asks for, the content of the layout, and
 * attributes that follow the page.
 */
export function drawnOut(
  { components }: Pick<SiteProject, 'components'>,
  nodes: readonly ProjectNode[],
  keep: (component: ProjectComponent) => boolean = () => false
): ProjectNode[] {
  const byName = new Map(components.map((component) => [component.name, component]))

  const use = (node: ProjectUse, around: Given | null): ProjectNode[] => {
    const component = byName.get(node.component)
    if (!component) return []
    if (keep(component)) return [node]
    const props = givenAll(node.props, around)
    return draw(component.tree, { props, content: node.content, outside: around })
  }

  const draw = (list: readonly ProjectNode[], around: Given | null): ProjectNode[] =>
    list.flatMap((node): ProjectNode[] => {
      switch (node.type) {
        case 'element':
          return [
            {
              ...node,
              attributes: givenAll(node.attributes, around),
              children: draw(node.children, around)
            }
          ]
        case 'use':
          return use(node, around)
        case 'words':
          return [{ type: 'text', text: wordsOf(around?.props[node.prop]) }]
        case 'content':
          return around ? draw(around.content[node.prop] ?? [], around.outside) : [node]
        default:
          return [node]
      }
    })
  return draw(nodes, null)
}

/** Attributes as one page has them. */
export const attributesOn = (
  attributes: Readonly<Record<string, ProjectValue>>,
  slug: string
): Record<string, string> => {
  const own = mapValues(attributes, (value) => {
    if (typeof value === 'string') return value
    return isChosen(value) ? (value.values.get(slug) ?? null) : null
  })
  return Object.fromEntries(
    Object.entries(own).filter((entry): entry is [string, string] => entry[1] !== null)
  )
}
