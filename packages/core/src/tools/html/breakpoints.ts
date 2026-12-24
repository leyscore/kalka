import * as v from 'valibot'

import { createBreakpoint, responsiveArtboards, responsiveParent } from '@kalka/scene-graph'

import { computeAllLayouts } from '#core/layout'
import { readForWidth } from '#core/tools/html/reading'
import { nodeIdInput, number, text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

export const addBreakpoint = defineTool({
  name: 'add_breakpoint',
  description:
    'Add a breakpoint to a top-level artboard: a linked copy at a narrower width (810 for tablet, 390 for phone) placed next to it. Its layers follow the wider artboard until you change them in the breakpoint with update_styles or update_node; those changes become @media rules in the HTML export. Adding, deleting or moving a layer in any of the artboards changes the shared structure.',
  execution: RUN.editAsync,
  input: v.strictObject({
    id: nodeIdInput,
    width: number('Breakpoint width in px', { min: 120 }),
    name: v.optional(text('Artboard name, such as "Phone"'))
  }),
  execute: async (figma, { id, width, name }) => {
    const graph = figma.graph
    const primary = graph.getNode(id)
    if (!primary) return notFound(id)
    const created = createBreakpoint(graph, id, width, name ?? `${primary.name} ${width}`)
    if (!created)
      return {
        error: `"${primary.name}" must be a top-level artboard wider than ${width}px, not itself a breakpoint`
      }
    const wider = responsiveParent(graph, created)
    if (wider) await readForWidth(graph, created, wider.width)
    if (created.parentId) computeAllLayouts(graph, created.parentId)
    return {
      id: created.id,
      name: created.name,
      artboards: responsiveArtboards(graph, id).map((artboard) => ({
        id: artboard.id,
        name: artboard.name,
        width: artboard.width
      }))
    }
  }
})
