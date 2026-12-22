import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { number, text, textList } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'
import { nodeToResult, notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

/** A layer in as few words as an agent can work with, a page being hundreds of them. */
interface TreeEntry extends Pick<SceneNode, 'id' | 'type' | 'name'>, Record<'w' | 'h', number> {
  children?: TreeEntry[]
  /** What a text layer says. */
  text?: string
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
    'Outline the current page: which layers it has and how they nest, with the type, name and size of each and what the text says. On a large page, ask for less with depth, root_id or node_types. get_node has the rest of what there is to know about a layer.',
  requiresCanvasKit: false,
  execution: RUN.read,
  input: v.strictObject({
    depth: v.optional(
      number('Levels to return, 1 for the top layers alone (default: all)', {
        min: 1
      })
    ),
    root_id: v.optional(text('ID of the layer to outline, instead of the page')),
    node_types: v.optional(
      textList('Types to keep, such as FRAME or TEXT; the layers that hold them stay too')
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
    'Read everything about a layer: its geometry, looks, layout and text, and the same for the layers inside it.',
  requiresCanvasKit: false,
  input: {
    depth: v.optional(number('Levels of children to return, 0 for the layer alone (default: all)'))
  },
  run: (layer, { depth }) => nodeToResult(layer, depth)
})
