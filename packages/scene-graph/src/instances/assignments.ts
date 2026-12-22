import type { ComponentPropertyReferenceField, SceneGraph, SceneNode } from '../'
import { componentPropertyOwners } from '../components/properties'
import { instancesAround, isInstance } from '../tree'

/**
 * What a component's properties set on a layer. That a slot's layers are assigned is left out:
 * `ownsSlotContent` tells it, and there is no field to set.
 */
type AssignedFields = Partial<Record<'visible' | 'text' | 'componentId', string>>

const ASSIGNED_FIELDS: Partial<Record<ComponentPropertyReferenceField, keyof AssignedFields>> = {
  VISIBLE: 'visible',
  TEXT: 'text',
  INSTANCE_SWAP: 'componentId'
}

/**
 * The value that an instance around a layer, or the layer itself, gives to a property. Only the
 * instance of the component that defines the property counts: one further out can have another
 * property with the same id.
 */
function assignedValue(
  graph: SceneGraph,
  instances: readonly SceneNode[],
  propertyId: string
): string | undefined {
  for (const instance of instances) {
    const { componentPropertyAssignments: assignments } = instance
    if (Object.hasOwn(assignments, propertyId)) return assignments[propertyId]
    const isDefinedHere = componentPropertyOwners(graph, instance).some((owner) =>
      owner.componentPropertyDefinitions.some(({ id }) => id === propertyId)
    )
    if (isDefinedHere) return undefined
  }
  return undefined
}

/** What the instances around a copy assign to the properties that set the layer it copies. */
export function assignedFields(
  graph: SceneGraph,
  copy: SceneNode,
  { componentPropertyReferences }: SceneNode
): AssignedFields {
  const assigned: AssignedFields = {}
  if (componentPropertyReferences.length === 0) return assigned
  const instances = instancesAround(graph, copy)
  if (isInstance(copy)) instances.unshift(copy)
  for (const { field, propertyId } of componentPropertyReferences) {
    const name = ASSIGNED_FIELDS[field]
    if (!name) continue
    const value = assignedValue(graph, instances, propertyId)
    if (value !== undefined) assigned[name] = value
  }
  return assigned
}

/** The text and the visibility among these, as the fields of the copy. */
export function assignedProps(
  copy: SceneNode,
  { visible, text }: AssignedFields
): Partial<SceneNode> {
  const props: Partial<SceneNode> = {}
  if (visible !== undefined) props.visible = visible === 'true'
  if (text !== undefined && copy.type === 'TEXT') props.text = text
  return props
}

/**
 * Gives new copies what their instance assigns: a component can get a layer with a property after
 * the instance assigned it.
 */
export function assignToNewCopies(graph: SceneGraph, copy: SceneNode): void {
  const assigned = assignedFields(graph, copy, copy)
  const props = assignedProps(copy, assigned)
  if (Object.keys(props).length > 0) graph.updateNode(copy.id, props)
  const { componentId } = assigned
  if (isInstance(copy) && componentId && graph.hasNode(componentId))
    graph.swapInstanceComponent(copy.id, componentId)
  for (const child of graph.getChildren(copy.id)) assignToNewCopies(graph, child)
}
