import { maxBy, sortBy } from 'es-toolkit'

import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  findLayerByPath,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { extractPageContext, findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'

import { changingWritten } from './written'
import { applyPresentVariables, type PresentVariables } from './variables'

/** What a preview changes in one instance. */
export interface InstanceState {
  /** By name, the variant values it cannot do without. */
  variants?: Record<string, string>
  /**
   * Values wanted on top of those, when a variant has them all. The hover look is one: a set may
   * have no variant for it, and the control then stays as it is.
   */
  prefer?: Record<string, string>
  /** By id, values for the component's other properties. */
  properties?: Record<string, string>
  /** Hidden layers to show, as paths from the island's root. */
  reveal?: string[]
}

type VariantValues = Readonly<Record<string, string>>

/** The component an instance draws, through the instances it may be nested in. */
function mainComponent(graph: SceneGraph, instance: SceneNode): SceneNode | undefined {
  let node: SceneNode | undefined = instance
  while (node?.type === 'INSTANCE')
    node = node.componentId ? graph.getNode(node.componentId) : undefined
  return node?.type === 'COMPONENT' ? node : undefined
}

/**
 * Picks a variant for a state: one with all the required values, with the preferred ones if there
 * is such a variant, and the closest to what the instance shows now.
 */
function variantFor(
  graph: SceneGraph,
  instance: SceneNode,
  { variants: required = {}, prefer = {} }: InstanceState
): SceneNode | undefined {
  const shown = mainComponent(graph, instance)
  const set = shown?.parentId ? graph.getNode(shown.parentId) : undefined
  if (!shown || set?.type !== 'COMPONENT_SET') return undefined
  const variants = graph.getChildren(set.id).filter(({ type }) => type === 'COMPONENT')
  /** How many of the values a variant has. */
  const matches = (variant: SceneNode, values: VariantValues) =>
    Object.keys(values).filter((name) => variant.componentPropertyValues[name] === values[name])
      .length
  const closest = (wanted: VariantValues) =>
    maxBy(
      variants.filter((variant) => matches(variant, wanted) === Object.keys(wanted).length),
      (variant) => matches(variant, shown.componentPropertyValues)
    )
  return closest({ ...required, ...prefer }) ?? closest(required)
}

/** Drops the sizes a file recorded, from a layer up to the page, so that layout works them out. */
function reflow(graph: SceneGraph, nodeId: string): void {
  let node = graph.getNode(nodeId)
  while (node) {
    if (node.derivedLayout) graph.updateNode(node.id, { derivedLayout: null })
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
}

/**
 * Shows an instance in its state, naming each layer it changes as it goes: the variant first, which
 * rebuilds the instance's layers, then the properties, then the layers to reveal.
 */
function* showState(
  graph: SceneGraph,
  rootId: string,
  instance: SceneNode,
  state: InstanceState
): Generator<string> {
  const variant = (state.variants ?? state.prefer) && variantFor(graph, instance, state)
  if (variant && variant.id !== instance.componentId) {
    // Controls are found by the names on their path, which must not change here.
    graph.swapInstanceComponent(instance.id, variant.id, { keepName: true })
    yield instance.id
  }
  const values = state.properties ?? {}
  for (const id of Object.keys(values)) {
    // Read again for each: a property may swap the component that defines the next one.
    const property = componentPropertyDefinitions(graph, instance).find((one) => one.id === id)
    if (!property) continue
    applyComponentPropertyValue(graph, instance.id, property, values[id])
    yield instance.id
  }
  for (const path of state.reveal ?? []) {
    const hidden = findLayerByPath(graph, rootId, path)
    if (hidden?.visible !== false) continue
    graph.updateNode(hidden.id, { visible: true })
    yield hidden.id
  }
}

/**
 * What a preview shows for `rootId`: a copy with each instance in its state and the prototype's
 * `variables` applied, after layout. `states` has the instances by path from the root. The shallow
 * ones go first, because a new variant replaces all the layers under it.
 */
export function resolvePlayState(
  source: SceneGraph,
  rootId: string,
  states: ReadonlyMap<string, InstanceState>,
  variables?: PresentVariables,
  /** Changes the copy before it is laid out, such as a persona's content. */
  prepare?: (graph: SceneGraph) => void
): SceneGraph {
  // Every variant its instances can switch to comes along. The variables and images stay the
  // document's own, since a state never changes them.
  const options = { componentSets: true, shareTables: true }
  const pageId = findPageId(source, rootId) ?? source.rootId
  const graph = extractPageContext({ graph: source, pageId, nodeIds: [rootId] }, options)
  const outerFirst = sortBy([...states], [([path]) => path.split('/').length])
  changingWritten(graph, () => {
    for (const [path, state] of outerFirst) {
      const instance = findLayerByPath(graph, rootId, path)
      if (instance?.type !== 'INSTANCE') continue
      for (const layerId of showState(graph, rootId, instance, state)) reflow(graph, layerId)
    }
    if (variables)
      for (const layerId of applyPresentVariables(graph, rootId, variables)) reflow(graph, layerId)
    prepare?.(graph)
  })
  computeAllLayouts(graph, rootId)
  return graph
}
