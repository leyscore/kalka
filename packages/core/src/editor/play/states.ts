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

/** Shows an instance of the copy in its state: first its variant, which rebuilds its layers. */
function applyState(
  graph: SceneGraph,
  rootId: string,
  instance: SceneNode,
  state: InstanceState
): void {
  const variant = state.variants || state.prefer ? variantFor(graph, instance, state) : undefined
  if (variant && variant.id !== instance.componentId) {
    // Its layer path names the control, so the instance keeps its name in every variant.
    graph.swapInstanceComponent(instance.id, variant.id, { keepName: true })
    reflow(graph, instance.id)
  }
  for (const [propertyId, value] of Object.entries(state.properties ?? {})) {
    const definitions = componentPropertyDefinitions(graph, instance)
    const definition = definitions.find(({ id }) => id === propertyId)
    if (!definition) continue
    applyComponentPropertyValue(graph, instance.id, definition, value)
    reflow(graph, instance.id)
  }
  for (const path of state.reveal ?? []) {
    const layer = findLayerByPath(graph, rootId, path)
    if (!layer || layer.visible) continue
    graph.updateNode(layer.id, { visible: true })
    reflow(graph, layer.id)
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
  // The root's page context with every variant its instances can switch to, reading the
  // document's own variables and images, since a state never changes them.
  const pageId = findPageId(source, rootId) ?? source.rootId
  const graph = extractPageContext(source, pageId, [rootId], {
    componentSets: true,
    shareTables: true
  })
  for (const [path, state] of sortBy([...states], [([path]) => path.split('/').length])) {
    const instance = findLayerByPath(graph, rootId, path)
    if (instance?.type === 'INSTANCE') applyState(graph, rootId, instance, state)
  }
  if (variables) for (const id of applyPresentVariables(graph, rootId, variables)) reflow(graph, id)
  prepare?.(graph)
  computeAllLayouts(graph, rootId)
  return graph
}
