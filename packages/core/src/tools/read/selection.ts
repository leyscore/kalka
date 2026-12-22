import * as v from 'valibot'

import { number, textList } from '#core/tools/input'
import { existingLayers, nodeToResult } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

/** How far `get_selection` describes the selection's children unless asked for more. */
const SELECTION_DEPTH = 1

export const getSelection = defineTool({
  name: 'get_selection',
  description:
    'See what the user has selected. Start here when they say "this" or point at something. Each layer comes with the children right inside it, and childCount says how many more there are below; get_node and describe look deeper.',
  requiresCanvasKit: false,
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({
    depth: v.optional(
      number(
        `Levels of children to return, 0 for the selected layers alone (default: ${SELECTION_DEPTH})`,
        { integer: true, min: 0 }
      )
    )
  }),
  execute: ({ currentPage }, { depth = SELECTION_DEPTH }) => ({
    selection: currentPage.selection.map((layer) => nodeToResult(layer, depth))
  })
})

export const selectNodes = defineTool({
  name: 'select_nodes',
  description: 'Select layers, in place of what is selected now.',
  requiresCanvasKit: false,
  execution: RUN.view,
  input: v.strictObject({ ids: textList('IDs of the layers') }),
  execute(figma, { ids }) {
    figma.currentPage.selection = existingLayers(figma, ids)
    return { selected: ids }
  }
})
