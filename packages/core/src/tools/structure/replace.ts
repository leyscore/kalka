import * as v from 'valibot'

import { text } from '#core/tools/input'
import { nodeSummary, notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const nodeReplaceWith = defineTool({
  name: 'node_replace_with',
  description: 'Swap a layer for a new one written in JSX, in the same place.',
  execution: RUN.editAsync,
  input: v.strictObject({
    id: text('ID of the layer to swap'),
    jsx: text('JSX of the new layer, as the render tool takes it')
  }),
  async execute(figma, { id, jsx }) {
    const replaced = figma.getNodeById(id)
    if (!replaced) return notFound(id)
    const { x, y, parent } = replaced
    const place = { x, y, parentId: parent?.id ?? figma.currentPageId }
    replaced.remove()

    const { designJSXRenderer } = await import('#core/design-jsx')
    const layers = await designJSXRenderer(figma.icons).renderJSX(figma.graph, jsx, place)
    const [first, ...others] = layers
    return {
      ...nodeSummary(first),
      ...(first.warnings && { warnings: first.warnings }),
      children: others.map(nodeSummary)
    }
  }
})
