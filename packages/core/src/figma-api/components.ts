import {
  createComponentPropertyId,
  type ComponentPropertyDefinition,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { cloneNodeProps } from '@kalka/scene-graph/copy'

import { becomesComponent, componentWrapProps } from '#core/editor/components/create'
import { applyVariantProperties, variantSetProps } from '#core/editor/components/variant-set'
import { wrapNodes } from '#core/editor/structure/container-wrap'

const hasRepeats = (ids: readonly string[]): boolean => new Set(ids).size < ids.length

const followsSwap = ({ componentPropertyReferences }: SceneNode): boolean =>
  componentPropertyReferences.some(({ field }) => field === 'INSTANCE_SWAP')

/** The layers with these IDs, or an error saying `requirement` when one is not of `types`. */
function layersOf(
  scene: SceneGraph,
  ids: readonly string[],
  types: ReadonlyArray<SceneNode['type']>,
  requirement: string
): SceneNode[] {
  return ids.map((id) => {
    const layer = scene.getNode(id)
    if (layer && types.includes(layer.type)) return layer
    throw new Error(requirement)
  })
}

/** Where a layer's component properties live: the set around it or, outside any, its component. */
function propertyOwner(scene: SceneGraph, { parentId }: SceneNode): SceneNode | undefined {
  const around = (type: SceneNode['type']) =>
    scene.closest(parentId ?? '', (layer) => layer.type === type)
  return around('COMPONENT_SET') ?? around('COMPONENT')
}

/**
 * Lets instances of a component swap the instances `slotIds` inside it, all by one new property
 * that offers `candidateIds` first. Returns the component or set that got the property.
 */
export function exposeInstanceSwap(
  scene: SceneGraph,
  slotIds: readonly string[],
  candidateIds: readonly string[],
  propertyName: string
): SceneNode {
  if (slotIds.length === 0) throw new Error('Provide at least one instance to expose')
  if (candidateIds.length === 0) throw new Error('Provide at least one candidate component')
  const name = propertyName.trim()
  if (!name) throw new Error('Property name must not be empty')

  if (hasRepeats(slotIds)) throw new Error('exposeInstanceSwap requires distinct INSTANCE nodes')
  const slots = layersOf(scene, slotIds, ['INSTANCE'], 'exposeInstanceSwap requires INSTANCE nodes')
  if (slots.some(followsSwap)) throw new Error('Instance already has an INSTANCE_SWAP property')
  layersOf(
    scene,
    candidateIds,
    ['COMPONENT', 'COMPONENT_SET'],
    'Candidates must be COMPONENT or COMPONENT_SET nodes'
  )
  if (hasRepeats(candidateIds)) throw new Error('Candidates must be distinct')

  const [owner, ...others] = slots.map((slot) => propertyOwner(scene, slot))
  if (!owner) throw new Error('Instance must be nested inside a COMPONENT or COMPONENT_SET')
  if (owner.componentPropertyDefinitions.some((property) => property.name === name)) {
    throw new Error(`A component property named "${name}" already exists`)
  }
  if (others.some((other) => other?.id !== owner.id)) {
    throw new Error('All instances must belong to the same component or component set')
  }

  const swap: ComponentPropertyDefinition = {
    id: createComponentPropertyId(),
    name,
    type: 'INSTANCE_SWAP',
    defaultValue: slots[0].componentId ?? candidateIds[0],
    preferredValues: [...candidateIds]
  }
  scene.updateNode(owner.id, {
    componentPropertyDefinitions: [...owner.componentPropertyDefinitions, swap]
  })
  const reference = { propertyId: swap.id, field: 'INSTANCE_SWAP' } as const
  for (const { id, componentPropertyReferences } of slots) {
    scene.updateNode(id, {
      componentPropertyReferences: [...componentPropertyReferences, reference]
    })
  }
  return owner
}

/** `figma.combineAsVariants`: the new set in `parentId` that holds `componentIds` as variants. */
export function combineComponentsAsVariants(
  scene: SceneGraph,
  componentIds: readonly string[],
  parentId: string,
  index?: number
): SceneNode {
  if (componentIds.length === 0) throw new Error('Need at least 1 component to combine as variants')
  if (hasRepeats(componentIds)) {
    throw new Error('combineAsVariants requires distinct COMPONENT nodes')
  }
  const required = 'combineAsVariants requires COMPONENT nodes'
  const variants = layersOf(scene, componentIds, ['COMPONENT'], required)
  if (!scene.hasNode(parentId)) throw new Error('Parent node not found')

  // The plugin API wraps the variants exactly; see `variantSetProps`.
  const look = variantSetProps(scene, variants, parentId, 'script')
  const set = wrapNodes(scene, 'COMPONENT_SET', variants, { parentId, index }, look)
  applyVariantProperties(scene, variants, set.id)
  return set
}

/**
 * Makes a component from a layer as Figma's `createComponentFromNode` does: a frame or group
 * becomes a new component with its look and children in its place in the stack, and any other
 * layer is wrapped; see `becomesComponent`. Unlike the canvas command, the component takes a new id.
 */
export function componentFromNode(scene: SceneGraph, node: SceneNode, parentId: string): SceneNode {
  const place = scene.getNode(parentId)?.childIds.indexOf(node.id) ?? -1
  const index = place < 0 ? undefined : place
  if (!becomesComponent(node)) {
    return wrapNodes(scene, 'COMPONENT', [node], { parentId, index }, componentWrapProps([node]))
  }
  const look = { ...cloneNodeProps(node, null), type: 'COMPONENT' } as const
  const component = scene.createNode('COMPONENT', parentId, look)
  for (const childId of node.childIds) scene.reparentNode(childId, component.id)
  if (index !== undefined) scene.insertChildAt(component.id, parentId, index)
  scene.deleteNode(node.id)
  return component
}
