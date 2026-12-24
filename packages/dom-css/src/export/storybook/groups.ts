import { behaviourArgs, type BehaviourArgs, type BooleanArg } from '#dom-css/behaviours/args'
import { claimName } from '#dom-css/names'
import { partition, uniq } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'

import { defaultVariant, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { deriveSlashVariantProperties } from '@kalka/scene-graph/variant-properties'

/**
 * What sets a variant property from a story when that is not a plain choice of its values. One
 * that draws a control on and off is a boolean. One that draws hover and the like is left alone,
 * but for a boolean `disabled`, where the design draws that.
 */
export type StoryControl =
  | ({ type: 'boolean' } & BooleanArg)
  | ({ type: 'state' } & Omit<NonNullable<BehaviourArgs['states']>, 'property'>)

/** A variant property of a group. */
export interface StoryProp {
  name: string
  /** What sets it, if not a choice of its values. */
  control?: StoryControl
  options: string[]
}

export interface StoryVariant {
  /** Its value for each of the group's props. */
  values: string[]
  node: SceneNode
}

/** What one story file shows: a component set, a component alone, or several named as if a set. */
export interface StoryGroup {
  /** The set's or the component's name, or what the names of several start with. */
  name: string
  props: StoryProp[]
  variants: StoryVariant[]
  /** The layer that is the whole group, when there is one, which can be a component in code. */
  owner?: SceneNode
}

const isShown = ({ visible, internalOnly }: SceneNode) => visible && !internalOnly

/** What sets a property, given what the behaviour of its component set does with it. */
function controlOf(property: string, args: BehaviourArgs | null): StoryControl | undefined {
  const boolean = args?.booleans.get(property)
  if (boolean) return { type: 'boolean', ...boolean }
  if (args?.states?.property !== property) return undefined
  return { type: 'state', ...omit(args.states, ['property']) }
}

/** Has layer names tell variants apart where their values do not, as in a set with a conflict. */
function withDistinctValues(group: StoryGroup): StoryGroup {
  const { variants } = group
  if (new Set(variants.map(({ values }) => JSON.stringify(values))).size === variants.length)
    return group
  const names = new Set<string>()
  const renamed = variants.map(({ node }) => ({
    node,
    values: [claimName(node.name, names, { separator: ' ' })]
  }))
  return { ...group, variants: renamed, props: [{ name: 'Variant', options: [...names] }] }
}

function setGroup(graph: SceneGraph, owner: SceneNode): StoryGroup {
  const properties = owner.componentPropertyDefinitions.filter(({ type }) => type === 'VARIANT')
  const components = graph
    .getChildren(owner.id)
    .filter((child) => child.type === 'COMPONENT' && isShown(child))
  // The default variant leads, as the first story of a file shows the component by itself.
  const initial = defaultVariant(graph, owner)
  const variants = partition(components, (component) => component === initial)
    .flat()
    .map((node) => ({
      node,
      values: properties.map(({ name }) => node.componentPropertyValues[name] ?? '')
    }))
  const args = behaviourArgs(graph, owner)
  const props = properties.map(({ name, variantOptions = [] }, at) => ({
    name,
    options: uniq([...variantOptions, ...variants.map(({ values }) => values[at])]),
    control: controlOf(name, args)
  }))
  return withDistinctValues({ name: owner.name, props, variants, owner })
}

const loneGroup = (owner: SceneNode): StoryGroup => ({
  name: owner.name,
  props: [],
  variants: [{ values: [], node: owner }],
  owner
})

/** `Button/Primary` and `Button/Secondary` as one `Button`, or each alone if they do not add up. */
function namedGroups(name: string, components: SceneNode[]): StoryGroup[] {
  const derived = deriveSlashVariantProperties(components, () => '')
  if (!derived) return components.map(loneGroup)
  const props = derived.definitions.map((it) => ({
    name: it.name,
    options: it.variantOptions ?? []
  }))
  const variants = components.map((node) => {
    const values = derived.variants.get(node.id)?.componentPropertyValues
    return { node, values: props.map((prop) => values?.[prop.name] ?? '') }
  })
  return [withDistinctValues({ name, props, variants })]
}

/** The topmost components and component sets of a page. Instances only show what those are. */
function* pageComponents(graph: SceneGraph, parent: SceneNode): Generator<SceneNode> {
  for (const layer of graph.getChildren(parent.id)) {
    if (!isShown(layer) || layer.type === 'INSTANCE') continue
    if (layer.type === 'COMPONENT' || layer.type === 'COMPONENT_SET') yield layer
    else yield* pageComponents(graph, layer)
  }
}

/** The groups on a page in the order of its layers, those made by names with slashes last. */
export function collectGroups(graph: SceneGraph, page: SceneNode): StoryGroup[] {
  const groups: StoryGroup[] = []
  const named = new Map<string, SceneNode[]>()
  for (const layer of pageComponents(graph, page)) {
    if (layer.type === 'COMPONENT_SET') {
      const group = setGroup(graph, layer)
      if (group.variants.length > 0) groups.push(group)
      continue
    }
    const slash = layer.name.indexOf('/')
    const prefix = slash === -1 ? '' : layer.name.slice(0, slash).trim()
    const siblings = named.get(prefix)
    if (!prefix) groups.push(loneGroup(layer))
    else if (siblings) siblings.push(layer)
    else named.set(prefix, [layer])
  }
  return [...groups, ...[...named].flatMap(([name, layers]) => namedGroups(name, layers))]
}
