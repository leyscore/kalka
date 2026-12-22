import * as v from 'valibot'

import { number, text, textList } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { describeLayer } from './tree'

export const describe = defineTool({
  name: 'describe',
  description:
    'Explain layers in words: what each one is for, how it looks and is laid out, what is inside, and what seems wrong with it. Without a depth, a small block is described down to its details and a large page in outline.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({
    id: v.optional(text('ID of the layer to describe')),
    ids: v.optional(textList('IDs of several layers to describe, instead of id')),
    grid: v.optional(number('Step of the grid that sizes and gaps should follow (default: 8)')),
    depth: v.optional(number('Levels of children to describe, 5 at most'))
  }),
  execute({ graph }, { id, ids, depth, grid = 8 }) {
    const describeOne = (layerId: string) => describeLayer(graph, layerId, { depth, grid })
    if (ids) return { nodes: ids.map(describeOne) }
    return id ? describeOne(id) : { error: 'Provide id (string) or ids (string[])' }
  }
})
