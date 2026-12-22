import * as v from 'valibot'

import { text, textList } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'
import { existingLayers, layersNamed, nodeSummary, notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const reparentNode = layerTool({
  name: 'reparent_node',
  description: 'Move a node into a different parent.',
  changes: 'document',
  id: 'Node ID to move',
  input: { parent_id: text('New parent node ID') },
  run(layer, { id, parent_id }, figma) {
    const parent = figma.getNodeById(parent_id)
    if (!parent) return notFound(parent_id, 'Parent')
    parent.appendChild(layer)
    return { id, parent_id }
  }
})

export const groupNodes = defineTool({
  name: 'group_nodes',
  description: 'Group selected nodes.',
  execution: RUN.edit,
  input: v.strictObject({ ids: textList('Node IDs to group', 2) }),
  execute(figma, { ids }) {
    const layers = layersNamed(figma, ids)
    if (!layers) return { error: 'Need at least 2 nodes to group' }
    return nodeSummary(figma.group(layers, layers[0].parent ?? figma.currentPage))
  }
})

export const ungroupNode = layerTool({
  name: 'ungroup_node',
  description: 'Ungroup a group node.',
  changes: 'document',
  id: 'Group node ID',
  run(group, { id }, figma) {
    figma.ungroup(group)
    return { ungrouped: id }
  }
})

export const flattenNodes = defineTool({
  name: 'flatten_nodes',
  description: 'Flatten nodes into a single vector.',
  execution: RUN.edit,
  input: v.strictObject({ ids: textList('Node IDs to flatten') }),
  execute: (figma, { ids }) => nodeSummary(figma.flattenNode(ids))
})

export const nodeToComponent = defineTool({
  name: 'node_to_component',
  description: 'Convert one or more frames/groups into components.',
  execution: RUN.edit,
  input: v.strictObject({ ids: textList('Node IDs to convert') }),
  execute: (figma, { ids }) => ({
    converted: existingLayers(figma, ids).map((layer) => {
      const originalId = layer.id
      const { id, name } = figma.createComponentFromNode(layer)
      return { id, name, originalId }
    })
  })
})
