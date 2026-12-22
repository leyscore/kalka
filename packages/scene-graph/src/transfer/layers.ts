import { mapValues } from 'es-toolkit/object'

import { cloneNodeProps } from '../copy'
import { forEachInstanceOverride, remapInstanceOverrideState } from '../instance-overrides'
import { STYLE_LINK_FIELDS } from '../fields/families'
import type { SceneNode } from '../types'
import { transferredId, type NodeTransferReferences } from './references'

/**
 * A layer's fields for another document, where what it refers to has other ids. Ids of the file
 * it was read from stay the same, and so does text that looks like an id.
 */
export function prepareNodeTransfer(
  source: SceneNode,
  references: NodeTransferReferences
): Partial<SceneNode> {
  const nodeId = (id: string) => transferredId(references.nodes, id, 'node')
  const variableId = (id: string) => transferredId(references.variables, id, 'variable')
  const propertyId = (id: string) => transferredId(references.properties, id, 'property')
  const styleId = (id: string) => transferredId(references.styles, id, 'style')
  /** A property's value names a component when the property swaps instances. */
  const propertyValue = (property: string, value: string): string => {
    const type = references.propertyTypes.get(property)
    if (!type) throw new Error(`Missing property transfer type: ${property}`)
    return type === 'INSTANCE_SWAP' && value !== '' ? nodeId(value) : value
  }

  const props = cloneNodeProps(source, null)
  props.componentId = source.componentId ? nodeId(source.componentId) : null
  props.instanceOverrides = remapInstanceOverrideState(source.instanceOverrides, {
    node: nodeId,
    variable: variableId
  })
  props.boundVariables = mapValues(source.boundVariables, variableId)
  props.variableModes = Object.fromEntries(
    Object.entries(source.variableModes).map(([collection, mode]) => [
      transferredId(references.collections, collection, 'collection'),
      transferredId(references.modes, mode, 'mode')
    ])
  )

  for (const link of STYLE_LINK_FIELDS) props[link] = source[link] ? styleId(source[link]) : null
  for (const path of [...(props.fillGeometry ?? []), ...(props.strokeGeometry ?? [])]) {
    if (path.fillStyleId) path.fillStyleId = styleId(path.fillStyleId)
  }

  props.componentPropertyDefinitions = source.componentPropertyDefinitions.map((definition) => ({
    ...structuredClone(definition),
    id: propertyId(definition.id),
    defaultValue: propertyValue(definition.id, definition.defaultValue)
  }))
  // A layer copied without the component that defines a property has nothing left to follow.
  props.componentPropertyReferences = source.componentPropertyReferences.flatMap((reference) => {
    const newId = references.properties.get(reference.propertyId)
    return newId ? [{ ...reference, propertyId: newId }] : []
  })
  props.componentPropertyAssignments = Object.fromEntries(
    Object.entries(source.componentPropertyAssignments).map(([property, value]) => [
      propertyId(property),
      propertyValue(property, value)
    ])
  )
  // Unlike the assignments, a variant's values are by the names of its properties.
  props.componentPropertyValues = { ...source.componentPropertyValues }
  return props
}

/** Every id by which a layer needs something else in the document, or might. */
export function* referencedIds(layer: SceneNode): Generator<string> {
  if (layer.componentId) yield layer.componentId
  yield* Object.values(layer.boundVariables)
  for (const link of STYLE_LINK_FIELDS) if (layer[link]) yield layer[link]
  for (const { fillStyleId } of [...layer.fillGeometry, ...layer.strokeGeometry])
    if (fillStyleId) yield fillStyleId

  for (const { id, type, defaultValue } of layer.componentPropertyDefinitions) {
    yield id
    if (type === 'INSTANCE_SWAP') yield defaultValue
  }
  for (const { propertyId } of layer.componentPropertyReferences) yield propertyId
  for (const assignment of Object.entries(layer.componentPropertyAssignments)) yield* assignment

  yield* layer.instanceOverrides.descendants.keys()
  const overrideIds: string[] = []
  forEachInstanceOverride(layer.instanceOverrides, (_, field, value) => {
    if (typeof value !== 'string') return
    const isLayer = field === 'componentId' || field === 'sourceComponentId'
    if (isLayer || field.startsWith('boundVariables/')) overrideIds.push(value)
  })
  yield* overrideIds
}
