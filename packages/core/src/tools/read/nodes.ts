import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { number, text, textList } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'
import { nodeToResult, notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

interface TreeEntry {
  id: string
  type: string
  name: string
  w: number
  h: number
  text?: string
  children?: TreeEntry[]
}

interface TreeLimits {
  /** Levels to return, the layers themselves counting as one. */
  depth: number
  /** Types to keep, along with what holds them; every type when absent. */
  types?: ReadonlySet<string>
}

function outline(
  graph: SceneGraph,
  layers: readonly SceneNode[],
  { depth, types }: TreeLimits
): TreeEntry[] {
  return layers.flatMap((layer) => {
    const inside =
      depth > 1 ? outline(graph, graph.getChildren(layer.id), { depth: depth - 1, types }) : []
    if (types && inside.length === 0 && !types.has(layer.type)) return []
    const { id, type, name, width: w, height: h } = layer
    return {
      id,
      type,
      name,
      w,
      h,
      ...(type === 'TEXT' && { text: layer.text }),
      ...(inside.length > 0 && { children: inside })
    }
  })
}

export const getPageTree = defineTool({
  name: 'get_page_tree',
  description:
    'Get the node tree of the current page. Returns lightweight hierarchy: id, type, name, size, and text for TEXT nodes. Use depth, root_id, or node_types to keep large pages small. Use get_node for full properties of a specific node.',
  requiresCanvasKit: false,
  execution: RUN.read,
  input: v.strictObject({
    depth: v.optional(
      number('Max nesting depth to return (1 = returned root nodes only). Default: unlimited', {
        min: 1
      })
    ),
    root_id: v.optional(text('Return only this node subtree instead of the whole current page')),
    node_types: v.optional(
      textList('Keep only these node types and their ancestors, for example FRAME or TEXT')
    )
  }),
  execute({ graph, currentPage }, { depth = Infinity, root_id: rootId, node_types: types }) {
    const limits = { depth, types: types && new Set(types) }
    if (rootId === undefined) {
      const { id, name } = currentPage
      return { page: name, children: outline(graph, graph.getChildren(id), limits) }
    }
    const root = graph.getNode(rootId)
    if (!root) return notFound(rootId)
    return { root: rootId, tree: outline(graph, [root], limits).at(0) ?? null }
  }
})

export const getNode = layerTool({
  name: 'get_node',
  description:
    'Get detailed properties of a node by ID. Use depth to limit child recursion (0 = node only, 1 = direct children, etc). Default: unlimited.',
  requiresCanvasKit: false,
  input: {
    depth: v.optional(
      number('Max depth of children to include (0 = no children). Default: unlimited')
    )
  },
  run: (layer, { depth }) => nodeToResult(layer, depth)
})
