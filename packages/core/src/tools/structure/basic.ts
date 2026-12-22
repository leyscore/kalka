import { number, text } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'
import { nodeSummary } from '#core/tools/layers'

export const deleteNode = layerTool({
  name: 'delete_node',
  description: 'Delete a node by ID.',
  changes: 'document',
  id: 'Node ID to delete',
  run(layer, { id }) {
    layer.remove()
    return { deleted: id }
  }
})

export const cloneNode = layerTool({
  name: 'clone_node',
  description: 'Clone (duplicate) a node.',
  changes: 'document',
  id: 'Node ID to clone',
  run: (layer) => nodeSummary(layer.clone())
})

export const renameNode = layerTool({
  name: 'rename_node',
  description: 'Rename a node in the layers panel.',
  changes: 'document',
  input: { name: text('New name') },
  run(layer, { id, name }) {
    layer.name = name
    return { id, name }
  }
})

export const nodeBounds = layerTool({
  name: 'node_bounds',
  description: 'Get absolute bounding box of a node.',
  exposure: { webmcp: false },
  run: (layer, { id }) => ({ id, bounds: layer.absoluteBoundingBox })
})

export const nodeMove = layerTool({
  name: 'node_move',
  description: 'Move a node to new coordinates.',
  changes: 'document',
  input: { x: number('X position'), y: number('Y position') },
  run(layer, { id, x, y }) {
    Object.assign(layer, { x, y })
    return { id, x, y }
  }
})

export const nodeResize = layerTool({
  name: 'node_resize',
  description: 'Resize a node.',
  changes: 'document',
  input: { width: number('Width', { min: 1 }), height: number('Height', { min: 1 }) },
  run(layer, { id, width, height }) {
    layer.resize(width, height)
    return { id, width, height }
  }
})
