import { groupBy, uniq } from 'es-toolkit/array'

import {
  createComponentPropertyId,
  type ComponentPropertyDefinition,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { Props } from '../fields'
import { componentScope } from './component-properties'

const variantsOf = (graph: SceneGraph, setId: string): SceneNode[] =>
  graph.getChildren(setId).filter((child) => child.type === 'COMPONENT')

/** The values in a variant's name: `State=On, Size=Large`. */
function valuesInName(name: string): Record<string, string> {
  const pairs = name.split(',').map((pair) => {
    const equals = pair.indexOf('=')
    if (equals === -1) return ['', '']
    return [pair.slice(0, equals).trim(), pair.slice(equals + 1).trim()]
  })
  return Object.fromEntries(pairs.filter(([property, value]) => property && value))
}

/** Gives a component set a variant property for each one its variants' names mention. */
export function inferVariantProperties(graph: SceneGraph, setId: string): void {
  const set = graph.getNode(setId)
  if (set?.type !== 'COMPONENT_SET') return
  const values = variantsOf(graph, setId).map(({ id, name }) => ({
    id,
    values: valuesInName(name)
  }))
  const defined = set.componentPropertyDefinitions
  const known = new Set(defined.filter(({ type }) => type === 'VARIANT').map(({ name }) => name))
  const mentioned = groupBy(
    values.flatMap((variant) => Object.entries(variant.values)),
    ([property]) => property
  )
  const inferred: ComponentPropertyDefinition[] = []
  for (const [name, pairs] of Object.entries(mentioned)) {
    if (known.has(name)) continue
    const variantOptions = uniq(pairs.map(([, value]) => value))
    const id = createComponentPropertyId()
    inferred.push({ id, name, type: 'VARIANT', defaultValue: variantOptions[0], variantOptions })
  }
  for (const variant of values)
    graph.updateNode(variant.id, { componentPropertyValues: variant.values })
  graph.updateNode(setId, { componentPropertyDefinitions: [...defined, ...inferred] })
}

/** The variant with the values the props ask for, or the first when none has them all. */
function pickVariant(graph: SceneGraph, set: SceneNode, props: Props): SceneNode | undefined {
  const asked = set.componentPropertyDefinitions
    .filter(({ name, type }) => type === 'VARIANT' && Object.hasOwn(props, name))
    .map(({ name }) => [name, String(props[name])])
  const variants = variantsOf(graph, set.id)
  const matches = ({ componentPropertyValues: values }: SceneNode) =>
    asked.every(([name, value]) => values[name] === value)
  return variants.find(matches) ?? variants.at(0)
}

/** What an element calls the component it is an instance of. */
export const componentReference = ({ component, componentId, of }: Props): unknown =>
  component ?? componentId ?? of

/**
 * Finds the components elements name. Names are searched for through the whole document, which
 * may be large while the JSX repeats a few of them, so each search is remembered.
 */
export class ComponentFinder {
  private readonly found = new Map<string, string>()

  constructor(private readonly graph: SceneGraph) {}

  /** The component to draw an instance of, with a component set narrowed to a variant. */
  find(props: Props): SceneNode | undefined {
    const reference = componentReference(props)
    if (typeof reference !== 'string') return undefined
    const named = this.lookUp(reference)
    return named?.type === 'COMPONENT_SET' ? pickVariant(this.graph, named, props) : named
  }

  /** The properties an element can set by name on the component it is an instance of. */
  propertyNames(props: Props): string[] {
    const component = this.find(props)
    const scope = component && componentScope(this.graph, component.id)
    return scope?.map(({ name }) => name) ?? []
  }

  private lookUp(reference: string): SceneNode | undefined {
    const byId = this.graph.getNode(reference)
    if (byId?.type === 'COMPONENT' || byId?.type === 'COMPONENT_SET') return byId
    const remembered = this.graph.getNode(this.found.get(reference) ?? '')
    if (remembered?.name === reference) return remembered
    const searched = this.search(reference)
    // A set may give way to a component of the same name drawn later, so it is not remembered.
    if (searched?.type === 'COMPONENT') this.found.set(reference, searched.id)
    return searched
  }

  /** The first component with a name, or else the first component set. */
  private search(name: string): SceneNode | undefined {
    let set: SceneNode | undefined
    for (const node of this.graph.getAllNodes()) {
      if (node.name !== name) continue
      if (node.type === 'COMPONENT') return node
      if (node.type === 'COMPONENT_SET') set ??= node
    }
    return set
  }
}
