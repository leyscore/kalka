import type { StateElement } from '#dom-css/behaviours/states/types'

import {
  behaviourOwner,
  instanceMainComponent,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { childElements, valuesOf, wordsOf } from './repeats'
import type { LayerRoles, VariantLayers } from './roles'
import { propsOf, type Choice, type ComponentModel } from './types'
import { componentUse, replaceLayer, shownText } from './uses'

/** A layer in a group, and the component it is an instance of. */
interface GroupMember {
  element: StateElement
  instance: SceneNode | undefined
  owner: SceneNode | undefined
}

/**
 * Turns the instances in a group's slot into items the group chooses among. They share one
 * component, the first one's, which `build` generates for the group; each stands for a value made
 * of its label. The group starts on the item that the design draws on, if there is one.
 */
export function groupItems(
  graph: SceneGraph,
  layers: VariantLayers,
  roles: LayerRoles,
  build: (owner: SceneNode) => ComponentModel | null
): { item: ComponentModel; choice: Choice } | null {
  const members = childElements(roles.part('items')).map((element): GroupMember => {
    const instance = layers.at(element).find(({ type }) => type === 'INSTANCE')
    const main = instance && instanceMainComponent(graph, instance)
    return { element, instance, owner: main && behaviourOwner(graph, main) }
  })
  const shared = members.find(({ owner }) => owner)?.owner
  const item = shared && build(shared)
  if (!item) return null

  const label = propsOf(item, 'text').at(0)
  const labels = members.map(
    ({ element, instance }) =>
      (label && instance && shownText(graph, instance, label.id)) || wordsOf(element)
  )
  const choice: Choice = { options: valuesOf(labels), default: null }
  for (const [at, { element, instance, owner }] of members.entries()) {
    if (!instance || owner?.id !== shared.id) continue
    const value = choice.options[at]
    const use = componentUse(graph, instance, item)
    if (use.on) choice.default ??= value
    const props = [{ name: 'value', value }, ...use.props]
    replaceLayer(element, { ...use, props, on: null }, roles)
  }
  return { item, choice }
}
