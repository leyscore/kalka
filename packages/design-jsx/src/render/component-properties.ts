import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'

import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  type ComponentPropertyDefinition,
  type ComponentPropertyReference,
  type NodeType,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { Fields, Props } from '../fields'
import { DESIGN_JSX_SUPPORTED_PROPERTIES } from '../schema'
import { parseScriptInput } from '../validation'

type Definitions = readonly ComponentPropertyDefinition[]

const strings = v.array(v.string())
const definitionList = v.array(
  v.object({
    id: v.string(),
    name: v.string(),
    type: v.picklist(['VARIANT', 'TEXT', 'BOOLEAN', 'INSTANCE_SWAP']),
    defaultValue: v.string(),
    variantOptions: v.optional(strings),
    preferredValues: v.optional(strings)
  })
) satisfies v.GenericSchema<ComponentPropertyDefinition[]>
const referenceList = v.array(
  v.object({ propertyId: v.string(), field: v.picklist(['VISIBLE', 'TEXT', 'INSTANCE_SWAP']) })
) satisfies v.GenericSchema<ComponentPropertyReference[]>
const assignmentMap = v.record(v.string(), v.string())

const hasDuplicates = (values: readonly string[]): boolean => uniq(values).length < values.length

function readDefinitions(input: unknown, type: NodeType): ComponentPropertyDefinition[] {
  if (type !== 'COMPONENT' && type !== 'COMPONENT_SET')
    throw new Error('Only components, component sets, and instances accept properties')
  const definitions = parseScriptInput('Invalid properties', definitionList, input)
  const variants = definitions.filter((definition) => definition.type === 'VARIANT')
  if (hasDuplicates(definitions.map(({ id }) => id)))
    throw new Error('Duplicate component property IDs')
  if (hasDuplicates(variants.map(({ name }) => name)))
    throw new Error('Duplicate variant property names')
  return definitions
}

/** Throws when a layer of this type cannot follow the property, or `scope` does not have it. */
function checkReference(
  { field, propertyId }: ComponentPropertyReference,
  type: NodeType,
  scope: Definitions | undefined
): void {
  if (field === 'TEXT' && type !== 'TEXT') throw new Error('TEXT properties require a text node')
  if (field === 'INSTANCE_SWAP' && type !== 'INSTANCE')
    throw new Error('INSTANCE_SWAP properties require an instance')
  if (!scope) return
  const property = scope.find(({ id }) => id === propertyId)
  if (!property) throw new Error(`Unknown component property reference: ${propertyId}`)
  const drives = property.type === 'BOOLEAN' ? 'VISIBLE' : property.type
  if (drives !== field) throw new Error(`Component property ${propertyId} cannot bind ${field}`)
}

/**
 * The component properties an element defines and those it follows, in the scene's own shapes.
 * `scope` is what the component around it defines, when there is one.
 */
export function componentFields(props: Props, type: NodeType, scope?: Definitions): Fields {
  const fields: Fields = {}
  // On an instance `properties` holds values, assigned once the instance exists.
  if (props.properties !== undefined && type !== 'INSTANCE')
    fields.componentPropertyDefinitions = readDefinitions(props.properties, type)
  if (props.propertyRefs !== undefined) {
    const references = parseScriptInput('Invalid propertyRefs', referenceList, props.propertyRefs)
    for (const reference of references) checkReference(reference, type, scope)
    fields.componentPropertyReferences = references
  }
  return fields
}

function definitionsOf(graph: SceneGraph, node: SceneNode): Definitions | undefined {
  switch (node.type) {
    case 'INSTANCE':
      return componentPropertyDefinitions(graph, node)
    case 'COMPONENT_SET':
      return node.componentPropertyDefinitions
    case 'COMPONENT': {
      const parent = graph.getNode(node.parentId ?? '')
      const shared = parent?.type === 'COMPONENT_SET' ? parent.componentPropertyDefinitions : []
      return [...shared, ...node.componentPropertyDefinitions]
    }
    default:
      return undefined
  }
}

/** What the component a layer is or sits in defines, with its set's properties for a variant. */
export function componentScope(graph: SceneGraph, nodeId: string): Definitions | undefined {
  for (let node = graph.getNode(nodeId); node; node = graph.getNode(node.parentId ?? '')) {
    const definitions = definitionsOf(graph, node)
    if (definitions) return definitions
  }
  return undefined
}

function findByName(definitions: Definitions, name: string) {
  const matches = definitions.filter((definition) => definition.name === name)
  if (matches.length < 2) return matches.at(0)
  const ids = matches.map(({ id }) => id).join(', ')
  throw new Error(`Component property name ${name} is ambiguous; use one of the IDs: ${ids}`)
}

/** Gives a new instance the values its element sets for the component's properties. */
export function assignInstanceProperties(
  graph: SceneGraph,
  instance: SceneNode,
  props: Props
): void {
  const assign = (property: ComponentPropertyDefinition, key: string, value: string) => {
    if (property.type === 'VARIANT')
      throw new Error('Select a component-set variant when creating the instance')
    if (property.type === 'BOOLEAN' && !['true', 'false'].includes(value))
      throw new Error(`Expected true or false for component property: ${key}`)
    if (!applyComponentPropertyValue(graph, instance.id, property, value))
      throw new Error(`Cannot assign component property: ${key}`)
  }

  // By name among the props, like a variant: `Title="Hello"`. Design JSX's own props stay its own.
  const named = Object.entries(props).filter(([key]) => !DESIGN_JSX_SUPPORTED_PROPERTIES.has(key))
  if (named.length > 0) {
    const assignable = componentPropertyDefinitions(graph, instance).filter(
      ({ type }) => type !== 'VARIANT'
    )
    for (const [key, value] of named) {
      const property = findByName(assignable, key)
      if (!property) continue
      if (!['string', 'boolean', 'number'].includes(typeof value))
        throw new Error(`Expected a string or boolean for component property: ${key}`)
      assign(property, key, String(value))
    }
  }

  // Or in `properties`, by ID or by name: saving a `.fig` gives properties new IDs.
  if (props.properties === undefined) return
  const heading = 'Invalid properties on <Instance>'
  const values = parseScriptInput(heading, assignmentMap, props.properties)
  const definitions = componentPropertyDefinitions(graph, instance)
  for (const [key, value] of Object.entries(values)) {
    const property = definitions.find(({ id }) => id === key) ?? findByName(definitions, key)
    if (!property) throw new Error(`Unknown component property: ${key}`)
    assign(property, key, value)
  }
}
