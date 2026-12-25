import { layerKind } from '#dom-css/behaviours/states/layers'
import type { StateElement } from '#dom-css/behaviours/states/types'

import {
  behaviourOwner,
  findComponentPropertyTargets,
  instanceMainComponent,
  isIconModified,
  readIcon,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { drawsAsMain } from './drawn'
import { placementOnly } from './placement'
import type { LayerRoles, VariantLayers } from './roles'
import type { ComponentModel, ComponentProp, ComponentUse, LayerUse } from './types'

/** Generated components by the id of the component set, or lone component, each is made from. */
export type GeneratedComponents = ReadonlyMap<string, ComponentModel>

/**
 * The words an instance shows for a text property. Words typed right into the layer leave the
 * value at its default, so a default value is only believed when no bound layer says otherwise.
 */
export function shownText(
  graph: SceneGraph,
  instance: SceneNode,
  propertyId: string
): string | undefined {
  const { componentPropertyAssignments: assigned } = instance
  const value = Object.hasOwn(assigned, propertyId) ? assigned[propertyId] : undefined
  const main = instanceMainComponent(graph, instance)
  const definitions = (main && behaviourOwner(graph, main))?.componentPropertyDefinitions ?? []
  const isDefault = definitions.some(
    ({ id, defaultValue }) => id === propertyId && defaultValue === value
  )
  if (value !== undefined && !isDefault) return value
  const layer = findComponentPropertyTargets(graph, instance, propertyId, { strict: false }).find(
    ({ field, node }) => field === 'TEXT' && node.type === 'TEXT'
  )
  return layer?.node.text ?? value
}

/** What an instance has for a prop, or undefined where it says nothing about it. */
function instanceValue(
  graph: SceneGraph,
  instance: SceneNode,
  variant: Record<string, string>,
  prop: ComponentProp
): string | boolean | undefined {
  if (prop.type === 'variant')
    return Object.hasOwn(variant, prop.property) ? variant[prop.property] : undefined
  if (prop.type === 'text') return shownText(graph, instance, prop.id)
  if (prop.type === 'slot') return undefined
  const assignments = instance.componentPropertyAssignments
  return Object.hasOwn(assignments, prop.id) ? assignments[prop.id] === 'true' : undefined
}

/** Uses a generated component for an instance, with what the instance has other than defaults. */
export function componentUse(
  graph: SceneGraph,
  instance: SceneNode,
  component: ComponentModel
): ComponentUse {
  const { args, isItem, value: control } = component
  const variant = instanceMainComponent(graph, instance)?.componentPropertyValues ?? {}
  const use: ComponentUse = { type: 'component', component: component.name, props: [], on: null }
  for (const [property, { name, on }] of args.booleans) {
    if (variant[property] !== on) continue
    // An item is on by being the one its group has chosen, which is no prop of the item.
    if (name === control?.name || (isItem && name !== 'disabled')) use.on = name
    else use.props.push({ name, value: true })
  }
  const { states } = args
  if (states?.disabled && variant[states.property] === states.disabled)
    use.props.push({ name: 'disabled', value: true })
  for (const prop of component.props) {
    const value = instanceValue(graph, instance, variant, prop)
    if (value !== undefined && prop.type !== 'slot' && value !== prop.default)
      use.props.push({ name: prop.name, value })
  }
  return use
}

/**
 * What a layer uses in place of its own layers: the component it is an instance of, or its icon.
 * An instance changed in ways that no prop could tell the component, or an icon that was redrawn,
 * uses nothing.
 */
function layerUse(
  graph: SceneGraph,
  layer: SceneNode,
  generated: GeneratedComponents
): LayerUse | null {
  const main = layer.type === 'INSTANCE' ? instanceMainComponent(graph, layer) : undefined
  const component = main && generated.get(behaviourOwner(graph, main)?.id ?? '')
  if (component && drawsAsMain(graph, layer, main)) return componentUse(graph, layer, component)
  const icon = readIcon(layer)
  return icon && !isIconModified(graph, layer) ? { type: 'icon', icon: icon.name } : null
}

/** Has a use stand in for a layer, whose own layers then are not drawn. */
export function replaceLayer(element: StateElement, use: LayerUse, roles: LayerRoles): void {
  roles.add(element, { use })
  element.children = []
  if (use.type === 'component') placementOnly(element)
}

/**
 * Uses components and icons for the layers inside `parent` that stand for one. Which it is comes
 * from the first variant that draws the element as it is here: at rest, or wherever it shows.
 */
export function useGenerated(
  graph: SceneGraph,
  parent: StateElement,
  layers: VariantLayers,
  roles: LayerRoles,
  generated: GeneratedComponents
): void {
  for (const element of parent.children) {
    if (element.type === 'text' || roles.of(element).use) continue
    const layer = layers.first(element, (it) => layerKind(graph, it) === element.kind)
    const use = layer && layerUse(graph, layer, generated)
    if (use) replaceLayer(element, use, roles)
    else useGenerated(graph, element, layers, roles, generated)
  }
}
