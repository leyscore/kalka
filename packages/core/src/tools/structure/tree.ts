import * as v from 'valibot'

import type { FigmaNodeProxy } from '#core/figma-api'
import { number } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'
import { nodeSummary, withStoredLayer, type LayerSummary } from '#core/tools/layers'

const exposure = { webmcp: false }

interface Branch extends LayerSummary {
  children?: Branch[]
}

/** A layer and what is inside it, `levels` deep; a layer without children lists none. */
function branchOf(layer: FigmaNodeProxy, levels: number): Branch {
  const inside = levels > 0 ? layer.children : []
  const branch: Branch = nodeSummary(layer)
  if (inside.length > 0) branch.children = inside.map((child) => branchOf(child, levels - 1))
  return branch
}

export const nodeTree = layerTool({
  name: 'node_tree',
  description: 'Get a node tree with types and hierarchy.',
  exposure,
  input: { depth: v.optional(number('Max depth (default: unlimited)')) },
  run: (layer, { depth = Infinity }) => branchOf(layer, depth)
})

export const nodeChildren = layerTool({
  name: 'node_children',
  description: 'Get direct children of a node.',
  exposure,
  run: (layer, { id }) => ({ id, children: layer.children.map(nodeSummary) })
})

export const nodeAncestors = layerTool({
  name: 'node_ancestors',
  description: 'Get the ancestor chain from a node to the page root.',
  exposure,
  input: { depth: v.optional(number('Max depth to traverse')) },
  run(layer, { id, depth }) {
    // Zero has always meant "no limit" here, as leaving it out does.
    const limit = depth || Infinity
    const ancestors: LayerSummary[] = []
    for (let above = layer.parent; above && ancestors.length < limit; above = above.parent)
      ancestors.push(nodeSummary(above))
    return { id, ancestors }
  }
})

export const nodeBindings = layerTool({
  name: 'node_bindings',
  description: 'Get variable bindings for a node.',
  exposure,
  // The Plugin API gives bindings as aliases; tools name the variables by their plain IDs.
  run: (_layer, { id }, figma) =>
    withStoredLayer(figma, id, ({ boundVariables }) => ({ id, bindings: boundVariables }))
})
