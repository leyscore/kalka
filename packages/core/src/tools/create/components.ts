import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'

import { createsComponentCycle } from '@kalka/scene-graph'

import type { FigmaComponentNode, FigmaNodeProxy } from '#core/figma-api'
import { prepareSlotInsert } from '#core/figma-api/slots'
import { insertIndexInput, number, text, textList } from '#core/tools/input'
import { layerTool, setLayerProperties } from '#core/tools/layer-tool'
import { layersNamed, nodeSummary, notFound, reporting } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const createComponent = layerTool({
  name: 'create_component',
  description: 'Convert a frame/group into a component.',
  changes: 'document',
  id: 'Node ID to convert',
  run: (layer, _args, figma) => nodeSummary(figma.createComponentFromNode(layer))
})

export const createInstance = defineTool({
  name: 'create_instance',
  description:
    'Create an instance of a component: a copy that follows its main, so changing the main ' +
    'changes every instance. Put it in a frame with parent_id (at insert_index among its ' +
    "children) to compose a section from the system's components.",
  execution: RUN.edit,
  input: v.strictObject({
    component_id: text('Component node ID'),
    parent_id: v.optional(text('Frame or page to put it in')),
    insert_index: insertIndexInput,
    x: v.optional(number('Left edge, in its parent')),
    y: v.optional(number('Top edge, in its parent'))
  }),
  execute(figma, { component_id, parent_id: parentId, insert_index: index, ...position }) {
    const { graph } = figma
    const main = figma.getNodeById(component_id)
    if (!main) return notFound(component_id, 'Component')
    if (parentId && !graph.hasNode(parentId)) return notFound(parentId, 'Parent')

    if (parentId) {
      if (createsComponentCycle(graph, main.id, parentId))
        return { error: `"${parentId}" is in the component itself, or in an instance of it` }
      prepareSlotInsert(graph, parentId)
    }
    const instance = main.createInstance()
    if (parentId) {
      graph.reparentNode(instance.id, parentId)
      if (index !== undefined) graph.insertChildAt(instance.id, parentId, index)
    }
    setLayerProperties(instance, position, { x: 'x', y: 'y' })
    return nodeSummary(instance)
  }
})

const isComponent = (layer: FigmaNodeProxy): layer is FigmaComponentNode =>
  layer.type === 'COMPONENT'

export const combineAsVariants = defineTool({
  name: 'combine_as_variants',
  description:
    'Make one component set out of components that have the same parent. Their names become the ' +
    'variant properties: "State=On, Size=Large" gives State and Size, and "Button/Primary" ' +
    'gives a property called Variant with the value Primary.',
  execution: RUN.edit,
  input: v.strictObject({ ids: textList('IDs of the components, two or more') }),
  execute(figma, { ids }) {
    const layers = layersNamed(figma, ids)
    if (!layers) return { error: 'One or more node IDs were not found' }
    if (layers.length < 2) return { error: 'Need at least 2 components to combine as variants' }
    if (!layers.every(isComponent)) return { error: 'combineAsVariants requires COMPONENT nodes' }
    const parents = uniq(layers.map((layer) => layer.parent?.id))
    if (parents.length > 1)
      return { error: 'combineAsVariants requires components to share a parent' }
    return reporting(() =>
      nodeSummary(figma.combineAsVariants(layers, layers[0].parent ?? figma.currentPage))
    )
  }
})

export const exposeInstanceSwap = defineTool({
  name: 'expose_instance_swap',
  description:
    'Let instances of a component choose what goes in place of nested instances: makes them one instance-swap property.',
  execution: RUN.edit,
  input: v.strictObject({
    instance_ids: textList('IDs of the nested instances'),
    candidate_ids: textList('IDs of the components to choose from'),
    property_name: v.optional(text('Name of the new property'))
  }),
  execute(figma, args) {
    const instances = layersNamed(figma, args.instance_ids)
    if (!instances) return { error: 'One or more instance IDs were not found' }
    const candidates = layersNamed(figma, args.candidate_ids)
    if (!candidates) return { error: 'One or more candidate IDs were not found' }
    return reporting(() =>
      nodeSummary(figma.exposeInstanceSwap(instances, candidates, args.property_name))
    )
  }
})
