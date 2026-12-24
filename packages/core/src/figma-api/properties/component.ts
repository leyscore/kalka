import { invert } from 'es-toolkit/object'

import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  createComponentPropertyId,
  exposedInstances,
  instanceExposureIssue,
  type InstanceExposureIssue,
  removeComponentProperty,
  resolveComponentPropertyValue,
  resolvedVariantDefinition,
  type ComponentPropertyDefinition,
  type ComponentPropertyReferenceField,
  type ComponentPropertyType,
  type NodeType,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import {
  measurePropertyText,
  reapplyInstanceComponentProperties
} from '#core/editor/components/properties'
import {
  findExactVariant,
  getComponentSet,
  variantValues
} from '#core/editor/components/variants/model'
import type { LayerHandle } from '#core/figma-api/layer'
import type { MethodTable, PropertyTable } from '#core/figma-api/property'
import type { FigmaNodeProxy } from '#core/figma-api/proxy'
import {
  assertSlotSettings,
  figmaSlotSettings,
  mergeSlotSettings,
  type FigmaSlotSettings
} from '#core/figma-api/slots'

/** A component an instance swap offers first, by its key. */
interface PreferredComponent {
  type: 'COMPONENT' | 'COMPONENT_SET'
  key: string
}

/** What scripts may say of a property next to its value. */
interface PropertyOptions {
  preferredValues?: PreferredComponent[]
  description?: string
  slotSettings?: FigmaSlotSettings
}

interface PropertyChanges extends PropertyOptions {
  name?: string
  defaultValue?: string | boolean
}

interface FigmaPropertyDefinition extends PropertyOptions {
  type: ComponentPropertyType
  defaultValue: string | boolean
  variantOptions?: string[]
}

interface FigmaPropertyValue extends PropertyOptions {
  type: ComponentPropertyType
  value: string | boolean
}

type Definition = ComponentPropertyDefinition

const COMPONENTS: ReadonlySet<NodeType> = new Set(['COMPONENT', 'COMPONENT_SET'])

/** Figma's name for each part of a layer a property can drive; a slot frame has `slotContentId`. */
const DRIVEN_PARTS = {
  VISIBLE: 'visible',
  TEXT: 'characters',
  INSTANCE_SWAP: 'mainComponent',
  SLOT_CONTENT: 'slotContentId'
} as const satisfies Record<ComponentPropertyReferenceField, string>

const REFERENCE_FIELDS: Partial<Record<string, ComponentPropertyReferenceField>> =
  invert(DRIVEN_PARTS)

/** Figma keys a variant by its name alone and any other property by its name and ID. */
const keyOf = ({ type, name, id }: Definition): string =>
  type === 'VARIANT' ? name : `${name}#${id}`

/** Documents store every value as a string; scripts see a boolean as one. */
const toScript = (type: ComponentPropertyType, value: string): string | boolean =>
  type === 'BOOLEAN' ? value === 'true' : value

const toDocument = (type: ComponentPropertyType, value: string | boolean): string =>
  String(type === 'BOOLEAN' ? String(value) === 'true' : value)

function preferredComponents(scene: SceneGraph, ids: readonly string[]): PreferredComponent[] {
  return ids.flatMap((id) => {
    const node = scene.getNode(id)
    if (node?.type !== 'COMPONENT' && node?.type !== 'COMPONENT_SET') return []
    return { type: node.type, key: node.componentKey ?? node.sourceLibraryKey ?? id }
  })
}

function optionsOf(scene: SceneGraph, definition: Definition): PropertyOptions {
  const { description, slotSettings, preferredValues } = definition
  return {
    ...(description && { description }),
    ...(slotSettings && { slotSettings: figmaSlotSettings(slotSettings) }),
    ...(preferredValues && { preferredValues: preferredComponents(scene, preferredValues) })
  }
}

/** Options as the document keeps them; slot settings build on those the property has. */
function storedOptions(
  type: ComponentPropertyType,
  { preferredValues, description, slotSettings }: PropertyOptions,
  current?: Definition
): Partial<Definition> {
  assertSlotSettings(type, slotSettings)
  return {
    ...(preferredValues && { preferredValues: preferredValues.map(({ key }) => key) }),
    ...(description !== undefined && { description }),
    ...(slotSettings && { slotSettings: mergeSlotSettings(current?.slotSettings, slotSettings) })
  }
}

/** The component a method edits the properties of. */
function requireComponent({ node }: LayerHandle, method: string): SceneNode {
  if (COMPONENTS.has(node.type)) return node
  throw new Error(`${method}() can only be called on components`)
}

/** The properties a layer defines or, for an instance, those it gives values to. */
function propertiesOf({ scene, node }: LayerHandle): Definition[] {
  if (node.type === 'INSTANCE') return componentPropertyDefinitions(scene, node)
  return node.componentPropertyDefinitions
}

const findProperty = (layer: LayerHandle, key: string): Definition | undefined =>
  propertiesOf(layer).find((definition) => keyOf(definition) === key)

function requireProperty(layer: LayerHandle, key: string): Definition {
  const definition = findProperty(layer, key)
  if (definition) return definition
  throw new Error(`Unknown component property: ${key}`)
}

/**
 * The properties a layer's parts can follow: those of the component it is in and of its set, or
 * those of the component behind the instance it is in.
 */
function propertiesAround({ scene, node }: LayerHandle): Definition[] {
  const owner = scene.closest(node.parentId ?? '', ({ type }) =>
    ['CANVAS', 'COMPONENT', 'INSTANCE'].includes(type)
  )
  if (owner?.type === 'INSTANCE') return componentPropertyDefinitions(scene, owner)
  if (owner?.type !== 'COMPONENT') return []
  const set = getComponentSet(scene, owner.parentId ?? '')
  return [...owner.componentPropertyDefinitions, ...(set?.componentPropertyDefinitions ?? [])]
}

const FOLLOWERS: ReadonlySet<NodeType> = new Set(['COMPONENT', 'FRAME', 'INSTANCE', 'TEXT'])

/** Whether an instance is exposed, itself or as the copy of one that is. */
function isExposed({ scene, node }: LayerHandle): boolean {
  if (node.type !== 'INSTANCE') return false
  if (node.isExposedInstance) return true
  const around = scene.closest(node.parentId ?? '', ({ type }) => type === 'INSTANCE')
  return !!around && exposedInstances(scene, around).includes(node)
}

/** What Figma answers when a script exposes an instance it may not. */
const EXPOSURE_REFUSALS: Record<InstanceExposureIssue, string> = {
  'nothing-to-expose':
    'Can only expose instances that have exposed nested instances or children with component property references.',
  'not-in-component':
    'Instance must be contained within a component or component set to be exposed.',
  'not-primary': 'Can only expose primary instances.'
}

export const componentProperties = {
  componentPropertyDefinitions: {
    get({ scene, node }): Record<string, FigmaPropertyDefinition> {
      if (!COMPONENTS.has(node.type)) return {}
      const isSet = node.type === 'COMPONENT_SET'
      return Object.fromEntries(
        node.componentPropertyDefinitions.map((own) => {
          const definition = isSet ? resolvedVariantDefinition(scene, node, own) : own
          const { type, defaultValue, variantOptions } = definition
          const described = {
            type,
            defaultValue: toScript(type, defaultValue),
            ...optionsOf(scene, definition),
            ...(variantOptions && { variantOptions: [...variantOptions] })
          }
          return [keyOf(definition), described]
        })
      )
    }
  },
  /** The property behind each part of the layer that follows one. */
  componentPropertyReferences: {
    get(layer): Record<string, string> | null {
      const { node } = layer
      if (!FOLLOWERS.has(node.type)) return null
      const keys = new Map(propertiesAround(layer).map((item) => [item.id, keyOf(item)]))
      return Object.fromEntries(
        node.componentPropertyReferences.map(({ field, propertyId }) => [
          DRIVEN_PARTS[field],
          keys.get(propertyId) ?? propertyId
        ])
      )
    },
    set(layer, references: Record<string, string> | null) {
      if (!references) {
        layer.change({ componentPropertyReferences: [] })
        return
      }
      const ids = new Map(propertiesAround(layer).map((item) => [keyOf(item), item.id]))
      layer.change({
        componentPropertyReferences: Object.entries(references).map(([part, key]) => ({
          propertyId: ids.get(key) ?? key,
          field: REFERENCE_FIELDS[part] ?? 'VISIBLE'
        }))
      })
    }
  },
  /** The values an instance has for its component's properties, defaults included. */
  componentProperties: {
    get(layer): Record<string, FigmaPropertyValue> {
      const { scene, node } = layer
      if (node.type !== 'INSTANCE') return {}
      return Object.fromEntries(
        propertiesOf(layer).map((definition) => {
          const { id, type, defaultValue } = definition
          const value = toScript(type, node.componentPropertyAssignments[id] ?? defaultValue)
          return [keyOf(definition), { type, value, ...optionsOf(scene, definition) }]
        })
      )
    }
  },
  isExposedInstance: {
    get: isExposed,
    set(layer, exposed: boolean) {
      const { scene, node } = layer
      if (node.type !== 'INSTANCE') {
        throw new Error('isExposedInstance is only supported on instances')
      }
      const issue = instanceExposureIssue(scene, node)
      // An instance with nothing to expose may still be set back to not exposed.
      if (issue && (exposed || issue !== 'nothing-to-expose')) {
        throw new Error(EXPOSURE_REFUSALS[issue])
      }
      layer.change({ isExposedInstance: exposed })
    }
  },
  exposedInstances: {
    get: ({ scene, node, host }): FigmaNodeProxy[] =>
      exposedInstances(scene, node).map(({ id }) => host.wrapNode(id))
  }
} satisfies PropertyTable

interface Assignment {
  definition: Definition
  value: string
}

/**
 * Switches an instance to the variant that has the given values and otherwise its own, or fails
 * before changing anything when its set has none.
 */
function switchVariant(scene: SceneGraph, instance: SceneNode, wanted: Assignment[]): void {
  const current = scene.getNode(instance.componentId ?? '')
  const set = getComponentSet(scene, current?.parentId ?? '')
  const variant =
    current && set
      ? findExactVariant(scene, set.id, {
          ...variantValues(scene, set.id, current),
          ...Object.fromEntries(wanted.map(({ definition, value }) => [definition.name, value]))
        })
      : undefined
  if (!variant) {
    throw new Error('in setProperties: Unable to find a variant with those property values')
  }
  if (variant.id === instance.componentId) return
  scene.swapInstanceComponent(instance.id, variant.id)
  reapplyInstanceComponentProperties({ graph: scene }, instance.id)
}

const cannotApply = (definition: Definition): Error =>
  new Error(`Unable to apply component property: ${keyOf(definition)}`)

const WITH_DEFAULT: ReadonlySet<ComponentPropertyType> = new Set([
  'BOOLEAN',
  'INSTANCE_SWAP',
  'TEXT'
])

export const componentMethods = {
  // Figma checks every name and the variant they make before changing anything.
  setProperties(layer, given: Record<string, string | boolean>): void {
    const { scene, node: instance } = layer
    if (instance.type !== 'INSTANCE') {
      throw new Error('setProperties() can only be called on instances')
    }
    const variants: Assignment[] = []
    const others: Assignment[] = []
    for (const [key, value] of Object.entries(given)) {
      const definition = findProperty(layer, key)
      if (!definition) {
        throw new Error(`in setProperties: Could not find a component property with name: '${key}'`)
      }
      const group = definition.type === 'VARIANT' ? variants : others
      group.push({ definition, value: String(value) })
    }
    const missing = others.find(
      ({ definition, value }) =>
        definition.type === 'INSTANCE_SWAP' && !resolveComponentPropertyValue(scene, value)
    )
    if (missing) throw cannotApply(missing.definition)

    if (variants.length > 0) switchVariant(scene, instance, variants)
    for (const { definition, value } of others) {
      if (!applyComponentPropertyValue(scene, instance.id, definition, value)) {
        throw cannotApply(definition)
      }
      measurePropertyText({ graph: scene }, instance.id, definition)
    }
  },

  /** Adds a property to a component and returns its key. */
  addComponentProperty(
    layer,
    name: string,
    type: ComponentPropertyType,
    defaultValue: string | boolean,
    options: PropertyOptions = {}
  ): string {
    const component = requireComponent(layer, 'addComponentProperty')
    const slot = { preferredValues: [], slotSettings: mergeSlotSettings(undefined, {}) }
    const added: Definition = {
      id: createComponentPropertyId(),
      name: name.trim(),
      type,
      defaultValue: toDocument(type, defaultValue),
      ...(type === 'SLOT' && slot),
      ...storedOptions(type, options)
    }
    layer.change({
      componentPropertyDefinitions: [...component.componentPropertyDefinitions, added]
    })
    return keyOf(added)
  },

  /** Edits a property of a component and returns its key, which a new name changes. */
  editComponentProperty(layer, key: string, changes: PropertyChanges): string {
    const component = requireComponent(layer, 'editComponentProperty')
    const current = requireProperty(layer, key)
    const { type } = current
    const { defaultValue } = changes
    if (defaultValue !== undefined && !WITH_DEFAULT.has(type)) {
      throw new Error(`defaultValue is not supported for ${type} properties`)
    }
    const name = changes.name?.trim() ?? current.name
    if (!name && changes.name !== undefined) throw new Error('Property name must not be empty')
    const edited: Definition = {
      ...current,
      name,
      ...(defaultValue !== undefined && { defaultValue: toDocument(type, defaultValue) }),
      ...storedOptions(type, changes, current)
    }
    layer.change({
      componentPropertyDefinitions: component.componentPropertyDefinitions.map((definition) =>
        definition.id === current.id ? edited : definition
      )
    })
    return keyOf(edited)
  },

  deleteComponentProperty(layer, key: string): void {
    const component = requireComponent(layer, 'deleteComponentProperty')
    removeComponentProperty(layer.scene, component.id, requireProperty(layer, key).id)
  }
} satisfies MethodTable
