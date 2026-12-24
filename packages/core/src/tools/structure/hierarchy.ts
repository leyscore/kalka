import * as v from 'valibot'

import { text, textList } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'
import { existingLayers, layersNamed, nodeSummary, notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const reparentNode = layerTool({
  name: 'reparent_node',
  description: 'Put a layer inside another one, above what is there already.',
  changes: 'document',
  id: 'ID of the layer to move',
  input: { parent_id: text('ID of the layer to put it in') },
  run(layer, { id, parent_id }, figma) {
    const parent = figma.getNodeById(parent_id)
    if (!parent) return notFound(parent_id, 'Parent')
    parent.appendChild(layer)
    return { id, parent_id }
  }
})

export const groupNodes = defineTool({
  name: 'group_nodes',
  description: 'Put layers together in a new group.',
  execution: RUN.edit,
  input: v.strictObject({ ids: textList('IDs of the layers, two or more', 2) }),
  execute(figma, { ids }) {
    const layers = layersNamed(figma, ids)
    if (!layers) return { error: 'Need at least 2 nodes to group' }
    return nodeSummary(figma.group(layers, layers[0].parent ?? figma.currentPage))
  }
})

export const ungroupNode = layerTool({
  name: 'ungroup_node',
  description: 'Take a group apart; its layers stay where they are.',
  changes: 'document',
  id: 'ID of the group',
  run(group, { id }, figma) {
    figma.ungroup(group)
    return { ungrouped: id }
  }
})

export const flattenNodes = defineTool({
  name: 'flatten_nodes',
  description: 'Merge layers into one vector layer, drawn as they look now.',
  execution: RUN.edit,
  input: v.strictObject({ ids: textList('IDs of the layers to merge') }),
  execute: (figma, { ids }) => nodeSummary(figma.flattenNode(ids))
})

export const nodeToComponent = defineTool({
  name: 'node_to_component',
  description: 'Make frames or groups main components, each in its place.',
  execution: RUN.edit,
  input: v.strictObject({ ids: textList('IDs of the frames or groups') }),
  execute: (figma, { ids }) => ({
    converted: existingLayers(figma, ids).map((layer) => {
      const originalId = layer.id
      const { id, name } = figma.createComponentFromNode(layer)
      return { id, name, originalId }
    })
  })
})
