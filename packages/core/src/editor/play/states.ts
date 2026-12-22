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

import { applyPresentVariables, type PresentVariables } from './variables'

/** How one instance of an island is shown: the variant, properties, and layers it displays. */
export interface InstanceState {
  /** Variant values by property name the instance must show. */
  variants?: Record<string, string>
  /**
   * Variant values shown when the set draws them together with `variants`, such as a hover
   * state; otherwise those properties keep the instance's own values where a variant allows.
   */
  prefer?: Record<string, string>
  /** Component property values by property id, such as a boolean that shows a layer. */
  properties?: Record<string, string>
  /** Layers, by path below the island root, shown even where the design hides them. */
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
 * The variant of the instance's set that shows `required`, and `prefer` too when one does, and
 * otherwise keeps as many of the instance's values as it can.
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

/** Let auto layout size a changed layer and its ancestors again, not as a `.fig` file recorded them. */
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
    // Its layer path names the control, so the instance keeps its name in every variant.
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
 * A private graph of the layer `rootId` with its instances shown in the given states, by layer
 * path below the root, and laid out again. Outer instances are applied before the layers inside
 * them, since a variant switch rebuilds what an instance contains. A prototype's `variables`
 * then give bound layers the values and modes it set. The document is untouched.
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
  for (const [path, state] of outerFirst) {
    const instance = findLayerByPath(graph, rootId, path)
    if (instance?.type !== 'INSTANCE') continue
    for (const layerId of showState(graph, rootId, instance, state)) reflow(graph, layerId)
  }
  if (variables)
    for (const layerId of applyPresentVariables(graph, rootId, variables)) reflow(graph, layerId)
  prepare?.(graph)
  computeAllLayouts(graph, rootId)
  return graph
}
