import type { ComponentPropAssignment, ComponentPropValue } from '#fig/instance-overrides/types'
import { compact, isEqual, sortBy } from 'es-toolkit'

import {
  KALKA_PLUGIN_DATA,
  variantOptions,
  type ComponentPropertyDefinition,
  type ComponentPropertyReferenceField,
  type SceneGraph,
  type SceneNode,
  type VariantPropSpec
} from '@kalka/scene-graph'

import { keepPluginData } from '../plugin-export'
import type { LayerDraft } from './draft'
import { parseGuidOrNull, type ExportSession } from './session'
import { slotAssignment, slotDefinition, type LayerWriter } from './slots'

/** What a component property sets on a layer, and the type of what it sets it to. */
const REFERENCES: Record<ComponentPropertyReferenceField, [field: string, type: string]> = {
  VISIBLE: ['VISIBLE', 'BOOLEAN'],
  TEXT: ['TEXT_DATA', 'STRING'],
  INSTANCE_SWAP: ['OVERRIDDEN_SYMBOL_ID', 'SYMBOL_ID'],
  SLOT_CONTENT: ['SLOT_CONTENT_ID', 'SLOT_CONTENT_ID']
}

type PropertyType = ComponentPropertyDefinition['type']

/** A property's value twice, as older and newer versions of Figma read it. */
function propertyValues(session: ExportSession, type: PropertyType, text: string) {
  if (type === 'BOOLEAN') {
    const value = { boolValue: text === 'true' }
    return { value, varValue: { value, dataType: 'BOOLEAN', resolvedDataType: 'BOOLEAN' } }
  }
  const guid =
    type === 'INSTANCE_SWAP' ? (session.nodeGuid(text) ?? parseGuidOrNull(text)) : undefined
  if (guid) {
    const swapped = { value: { symbolIdValue: { guid } } }
    return {
      value: { guidValue: guid },
      varValue: { ...swapped, dataType: 'SYMBOL_ID', resolvedDataType: 'SYMBOL_ID' }
    }
  }
  const value: ComponentPropValue = { textValue: { characters: text } }
  const varValue = { value: { textValue: text }, dataType: 'STRING', resolvedDataType: 'STRING' }
  return { value, varValue }
}

/** The values a property offers: components by their key in a library, or a variant's options. */
function preferredValues(graph: SceneGraph, definition: ComponentPropertyDefinition) {
  const { type, preferredValues: components = [], variantOptions: options = [] } = definition
  if ((type === 'INSTANCE_SWAP' || type === 'SLOT') && components.length > 0) {
    const instanceSwapValues = components.map((id) => {
      const component = graph.getNode(id)
      return {
        type: 'COMPONENT',
        key: component?.componentKey || component?.sourceLibraryKey || id
      }
    })
    return { instanceSwapValues }
  }
  return type === 'VARIANT' && options.length > 0 ? { stringValues: [...options] } : undefined
}

function propertyDefinition(session: ExportSession, definition: ComponentPropertyDefinition) {
  const { id, name, type, description, defaultValue } = definition
  const record: Record<string, unknown> = {
    id: session.propertyGuid(id),
    name,
    type: type === 'BOOLEAN' ? 'BOOL' : type,
    preferredValues: preferredValues(session.graph, definition)
  }
  if (description) record.description = description
  if (type === 'SLOT') return Object.assign(record, slotDefinition(definition))
  const { value: initialValue, varValue } = propertyValues(session, type, defaultValue)
  return Object.assign(record, { initialValue, varValue })
}

/**
 * Which properties of its component a layer follows. Figma has two places for them, and finds
 * slots in the newer one only.
 */
function writeReferences({ session, node, record }: LayerDraft) {
  const references = node.componentPropertyReferences.map(({ propertyId, field }) => {
    const [componentPropNodeField, resolvedDataType] = REFERENCES[field]
    return { defID: session.propertyGuid(propertyId), componentPropNodeField, resolvedDataType }
  })
  if (references.length > 0) {
    const entries = references.map(({ defID, componentPropNodeField, resolvedDataType }) => ({
      variableField: componentPropNodeField,
      variableData: {
        value: { propRefValue: { defId: defID } },
        dataType: 'PROP_REF',
        resolvedDataType
      }
    }))
    record.parameterConsumptionMap = { entries }
  }
  return references
    .filter(({ resolvedDataType }) => resolvedDataType !== 'SLOT_CONTENT_ID')
    .map(({ defID, componentPropNodeField }) => ({ defID, componentPropNodeField }))
}

/** The values an instance has for the properties of its component, as records. */
function assignments(
  session: ExportSession,
  node: SceneNode,
  writeLayer: LayerWriter
): ComponentPropAssignment[] {
  const values = Object.entries(node.componentPropertyAssignments)
  return compact(
    values.map(([property, value]) => {
      const type = session.properties.get(property)?.type
      if (!type) return undefined
      if (type === 'SLOT') return slotAssignment(session, node, property, writeLayer)
      const defID = session.propertyGuid(property)
      return { defID, ...propertyValues(session, type, value) }
    })
  )
}

/**
 * What a variant is among those of its set, by the names it has now: renaming the variant or a
 * property changes them. The order its file had them in stays while they say the same.
 */
function variantSpecs(graph: SceneGraph, node: SceneNode): VariantPropSpec[] {
  const { variantPropSpecs: saved, componentPropertyValues: values } = node
  const set = node.parentId ? graph.getNode(node.parentId) : undefined
  if (node.type !== 'COMPONENT' || set?.type !== 'COMPONENT_SET') return saved
  const specs = set.componentPropertyDefinitions
    .filter(({ type, name }) => type === 'VARIANT' && Object.hasOwn(values, name))
    .map(({ id, name }) => ({ propDefId: id, value: values[name] }))
  const byProperty = (list: VariantPropSpec[]) => sortBy(list, ['propDefId'])
  return isEqual(byProperty(saved), byProperty(specs)) ? saved : specs
}

/** What a layer is to libraries, as a component or a style they publish. */
function writePublication({ node, record }: LayerDraft): void {
  const { componentKey, sourceLibraryKey, symbolDescription } = node
  if (componentKey) record.componentKey = componentKey
  if (sourceLibraryKey) record.sourceLibraryKey = sourceLibraryKey
  const publishID = parseGuidOrNull(node.publishId ?? '')
  if (publishID) record.publishID = publishID
  const overrideKey = parseGuidOrNull(node.overrideKey ?? '')
  if (overrideKey) record.overrideKey = overrideKey
  if (node.sharedSymbolVersion) record.sharedSymbolVersion = node.sharedSymbolVersion
  if (node.publishedVersion) record.publishedVersion = node.publishedVersion
  if (node.isPublishable || node.type === 'COMPONENT_SET') record.isPublishable = node.isPublishable
  if (node.isSymbolPublishable || node.type === 'COMPONENT')
    record.isSymbolPublishable = node.isSymbolPublishable
  if (symbolDescription) {
    record.symbolDescription = symbolDescription
    // Figma shows a style's from another field.
    if (node.sharedStyleType) record.description = symbolDescription
  }
  if (node.symbolLinks.length > 0) record.symbolLinks = structuredClone(node.symbolLinks)
}

/**
 * What makes a frame a set of variants to Figma, which takes one without the flag for a frame of
 * loose components, and the order it lists each property's values in.
 */
function writeSet({ session, node, record, saved }: LayerDraft): void {
  if (node.type !== 'COMPONENT_SET') return
  keepPluginData(node, KALKA_PLUGIN_DATA.nodeType, node.type)
  record.isStateGroup = true
  const orders = node.componentPropertyDefinitions
    .filter(({ type }) => type === 'VARIANT')
    .map((definition) => ({
      property: definition.name,
      values: variantOptions(session.graph, node, definition)
    }))
  if (orders.length > 0 && !('stateGroupPropertyValueOrders' in saved))
    record.stateGroupPropertyValueOrders = orders
}

/** What a layer is to components: one, a set of them, an instance, or a part that follows one. */
export function writeComponentFields(draft: LayerDraft, writeLayer: LayerWriter): void {
  const { session, node, record, saved } = draft
  writePublication(draft)
  writeSet(draft)
  if (node.isExposedInstance) record.propsAreBubbled = true
  const fields = {
    componentPropDefs: node.componentPropertyDefinitions.map((definition) =>
      propertyDefinition(session, definition)
    ),
    componentPropRefs: writeReferences(draft),
    componentPropAssignments: assignments(session, node, writeLayer),
    variantPropSpecs: variantSpecs(session.graph, node).map(({ propDefId, value }) => ({
      propDefId: session.propertyGuid(propDefId),
      value
    }))
  }
  // What the file had stands until it is edited: Figma's own say more than Kalka keeps.
  for (const [field, values] of Object.entries(fields))
    if (values.length > 0 && !(field in saved)) record[field] = values
}
