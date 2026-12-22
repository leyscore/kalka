import type { Editor } from '@kalka/core/editor'
import { canCreateInstance } from '@kalka/scene-graph'
import type { ComponentPropertyDefinition, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { MIXED, type MixedValue } from '#vue/controls/node-props/helpers'
import type { Option } from '#vue/shared/options'

/** A choice of a variant or instance swap property. */
export interface ComponentPropertyOption extends Option<string> {
  /** The property holds a component the document no longer has. */
  missing?: boolean
  /** No variant combines this value with the instance's other values. */
  disabled?: boolean
  /** The property recommends this component. */
  preferred?: boolean
}

/** A component property as the panel edits it, for every selected instance at once. */
export interface ComponentPropertyControl extends Pick<
  ComponentPropertyDefinition,
  'id' | 'name' | 'type'
> {
  value: MixedValue<string>
  /** The choices; empty for properties that are typed or switched. */
  options: ComponentPropertyOption[]
}

/** Orders choices: the recommended ones first, then by name. */
export function byPreference<Choice extends { preferred?: boolean }>(
  nameOf: (choice: Choice) => string
) {
  return (a: Choice, b: Choice): number =>
    Number(b.preferred ?? false) - Number(a.preferred ?? false) ||
    nameOf(a).localeCompare(nameOf(b))
}

/**
 * The properties that several instances can edit together: all of them when every instance has the
 * same ones in the same order, otherwise none.
 */
export function compatibleComponentPropertyDefinitions(
  definitions: ComponentPropertyDefinition[][]
): ComponentPropertyDefinition[] {
  const [shared = [], ...others] = definitions
  const matches = (items: ComponentPropertyDefinition[]) =>
    items.length === shared.length &&
    items.every(({ id, type }, index) => id === shared[index].id && type === shared[index].type)
  return others.every(matches) ? shared : []
}

/** The instances' shared value, or MIXED when they differ. */
export function mergedComponentPropertyValue(values: string[]): MixedValue<string> {
  const [shared = '', ...others] = new Set(values)
  return others.length > 0 ? MIXED : shared
}

/** A component's name among swap choices, after its set's: variant names repeat across sets. */
export function swapOptionLabel(graph: SceneGraph, component: SceneNode): string {
  const { name, parentId } = component
  const parent = parentId ? graph.getNode(parentId) : undefined
  return parent?.type === 'COMPONENT_SET' ? `${parent.name} / ${name}` : name
}

/**
 * The components a swap property can show, its preferred ones first, then the current one when it
 * is not among them. `parentIds` hold the layers it swaps: a component around one of them would
 * end up inside itself, so it is not offered.
 */
export function instanceSwapOptions(
  graph: SceneGraph,
  components: SceneNode[],
  definition: ComponentPropertyDefinition,
  value: string,
  parentIds: readonly string[] = []
): ComponentPropertyOption[] {
  const preferredKeys = new Set(definition.preferredValues)
  const options: ComponentPropertyOption[] = []
  for (const component of components) {
    const { id, type, componentKey, sourceLibraryKey } = component
    if (type !== 'COMPONENT') continue
    if (!parentIds.every((parentId) => canCreateInstance(graph, id, parentId))) continue
    options.push({
      value: id,
      label: swapOptionLabel(graph, component),
      preferred: [componentKey, sourceLibraryKey].some((key) => !!key && preferredKeys.has(key))
    })
  }
  options.sort(byPreference(({ label }) => label))

  if (value && options.every((option) => option.value !== value)) {
    const current = graph.getNode(value)
    const label = current ? swapOptionLabel(graph, current) : value
    options.push({ value, label, missing: !current })
  }
  return options
}

/** A variant property's values, disabled where no variant matches the instance's other values. */
export function variantOptions(
  editor: Editor,
  instance: SceneNode,
  propertyName: string
): ComponentPropertyOption[] {
  const values = editor.getVariantOptionAvailability(instance.id, propertyName)
  return values.map(({ value, available }) => ({ value, label: value, disabled: !available }))
}
