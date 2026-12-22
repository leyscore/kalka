import * as v from 'valibot'

import { number, textList } from '#core/tools/input'
import { existingLayers, nodeToResult } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

/** How far `get_selection` describes the selection's children unless asked for more. */
const SELECTION_DEPTH = 1

export const getSelection = defineTool({
  name: 'get_selection',
  description:
    'Get the selected nodes: the place to start when the user points at layers. Returns each selected node with its direct children by default; children past the depth are counted as childCount. Use get_node or describe for deeper branches.',
  requiresCanvasKit: false,
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({
    depth: v.optional(
      number(
        `Levels of children to include (0 = selected nodes only). Default: ${SELECTION_DEPTH}`,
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
  description: 'Select one or more nodes by ID.',
  requiresCanvasKit: false,
  execution: RUN.view,
  input: v.strictObject({ ids: textList('Node IDs to select') }),
  execute(figma, { ids }) {
    figma.currentPage.selection = existingLayers(figma, ids)
    return { selected: ids }
  }
})
