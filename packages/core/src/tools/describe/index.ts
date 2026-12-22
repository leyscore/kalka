import * as v from 'valibot'

import { number, text, textList } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { describeLayer } from './tree'

export const describe = defineTool({
  name: 'describe',
  description:
    'Semantic description of one or more nodes. Pass `id` for a single node, or `ids` for multiple nodes in one call. Omit depth for auto — adapts to subtree size (small block → deeper, large page → shallower).',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({
    id: v.optional(text('Node ID (single node)')),
    ids: v.optional(textList('Node IDs (multiple nodes in one call)')),
    depth: v.optional(number('Override depth (auto if omitted, max: 5)')),
    grid: v.optional(number('Grid size for alignment checks (default: 8)'))
  }),
  execute({ graph }, { id, ids, depth, grid = 8 }) {
    const describeOne = (layerId: string) => describeLayer(graph, layerId, { depth, grid })
    if (ids) return { nodes: ids.map(describeOne) }
    return id ? describeOne(id) : { error: 'Provide id (string) or ids (string[])' }
  }
})
