import * as v from 'valibot'

import { createsComponentCycle } from '@kalka/scene-graph'

import type { FigmaComponentNode, FigmaNodeProxy } from '#core/figma-api'
import { prepareSlotInsert } from '#core/figma-api/slots'
import { insertIndexInput, toolNumber } from '#core/tools/input'
import { defineTool, nodeSummary, requireNodes } from '#core/tools/schema'

export const createComponent = defineTool({
  name: 'create_component',

  description: 'Convert a frame/group into a component.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Node ID to convert'))
  }),
  execute: (figma, { id }) => {
    const node = figma.getNodeById(id)
    if (!node) return { error: `Node "${id}" not found` }
    const component = figma.createComponentFromNode(node)
    return nodeSummary(component)
  }
})

export const createInstance = defineTool({
  name: 'create_instance',

  description:
    "Create an instance of a component: a copy that follows its main, so changing the main changes every instance. Put it in a frame with parent_id (at insert_index among its children) to compose a section from the system's components.",
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    component_id: v.pipe(v.string(), v.description('Component node ID')),
    parent_id: v.optional(v.pipe(v.string(), v.description('Frame or page to put it in'))),
    insert_index: insertIndexInput,
    x: v.optional(toolNumber(v.pipe(v.number(), v.description('Left edge, in its parent')))),
    y: v.optional(toolNumber(v.pipe(v.number(), v.description('Top edge, in its parent'))))
  }),
  execute: (figma, args) => {
    const component = figma.getNodeById(args.component_id)
    if (!component) return { error: `Component "${args.component_id}" not found` }
    if (args.parent_id && !figma.graph.getNode(args.parent_id))
      return { error: `Parent "${args.parent_id}" not found` }
    if (args.parent_id) {
      if (createsComponentCycle(figma.graph, component.id, args.parent_id))
        return { error: `"${args.parent_id}" is in the component itself, or in an instance of it` }
      prepareSlotInsert(figma.graph, args.parent_id)
    }
    const instance = component.createInstance()
    if (args.parent_id) {
      figma.graph.reparentNode(instance.id, args.parent_id)
      if (args.insert_index !== undefined)
        figma.graph.insertChildAt(instance.id, args.parent_id, args.insert_index)
    }
    if (args.x !== undefined) instance.x = args.x
    if (args.y !== undefined) instance.y = args.y
    return nodeSummary(instance)
  }
})

export const combineAsVariants = defineTool({
  name: 'combine_as_variants',

  description:
    'Combine components sharing a parent into a component set (variant set). Components named ' +
    'as Figma names variants, "State=On, Size=Large", get those variant properties; names like ' +
    '"Button/Primary" derive a Variant property from the segments after the first slash.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    ids: v.pipe(v.array(v.string()), v.minLength(1), v.description('Component node IDs to combine'))
  }),
  execute: (figma, { ids }) => {
    const nodes = requireNodes(figma, ids)
    if (!nodes) return { error: 'One or more node IDs were not found' }
    if (nodes.length < 2) return { error: 'Need at least 2 components to combine as variants' }
    if (!nodes.every((node): node is FigmaComponentNode => node.type === 'COMPONENT')) {
      return { error: 'combineAsVariants requires COMPONENT nodes' }
    }
    const parent = nodes[0].parent ?? figma.currentPage
    if (!nodes.every((node) => node.parent?.id === parent.id)) {
      return { error: 'combineAsVariants requires components to share a parent' }
    }
    try {
      const componentSet = figma.combineAsVariants(nodes, parent)
      return nodeSummary(componentSet)
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }
})

export const exposeInstanceSwap = defineTool({
  name: 'expose_instance_swap',

  description: 'Expose nested instances as an instance-swap slot on their component.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    instance_ids: v.pipe(v.array(v.string()), v.minLength(1), v.description('Instance node IDs')),
    candidate_ids: v.pipe(
      v.array(v.string()),
      v.minLength(1),
      v.description('Candidate component node IDs')
    ),
    property_name: v.optional(v.pipe(v.string(), v.description('Property name')))
  }),
  execute: (figma, { instance_ids, candidate_ids, property_name }) => {
    const slots = instance_ids
      .map((id) => figma.getNodeById(id))
      .filter((node): node is FigmaNodeProxy => node !== null)
    if (slots.length !== instance_ids.length)
      return { error: 'One or more instance IDs were not found' }
    const candidates = candidate_ids
      .map((id) => figma.getNodeById(id))
      .filter((node): node is FigmaNodeProxy => node !== null)
    if (candidates.length !== candidate_ids.length)
      return { error: 'One or more candidate IDs were not found' }
    try {
      return nodeSummary(figma.exposeInstanceSwap(slots, candidates, property_name))
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }
})
