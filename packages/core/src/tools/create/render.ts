import * as v from 'valibot'

import {
  finishRenderPlacement,
  jsxPlacement,
  resolveRenderPlacement
} from '#core/design-jsx/placement'
import { prepareSlotInsert } from '#core/figma-api/slots'
import { number, text } from '#core/tools/input'
import { nodeSummary } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const render = defineTool({
  name: 'render',
  description:
    'Render JSX to design nodes. Supports inline SVG paths, including open stroked paths: <svg ' +
    'viewBox="0 0 24 24" size={24}><path d="M2 12 L22 12" stroke="#000" fill="none" /></svg>. ' +
    'Use replace_id to replace a placeholder while preserving its position. Render one visual ' +
    'group per call, such as one section of a page into its parent, so the user watches the ' +
    'design build.',
  execution: RUN.editAsync,
  input: v.strictObject({
    replace_id: v.optional(
      text('Node ID to replace — new node takes its position in parent, old node is deleted')
    ),
    parent_id: v.optional(text('Parent node ID to render into')),
    insert_index: v.optional(
      number('Position among siblings (0 = first child). Omit to append at end.')
    ),
    x: v.optional(number('X position of the root node')),
    y: v.optional(number('Y position of the root node')),
    jsx: text('JSX string to render')
  }),
  async execute(figma, args) {
    const { graph } = figma
    // The renderer is loaded by the first call that draws, not by every host that lists tools.
    const jsx = await import('#core/design-jsx')
    const placement = jsxPlacement(resolveRenderPlacement(graph, args, figma.currentPageId))
    prepareSlotInsert(graph, placement.parentId)
    const layers = await jsx.designJSXRenderer(figma.icons).renderJSX(graph, args.jsx, placement)
    finishRenderPlacement(graph, layers, placement)

    const [root, ...siblings] = layers
    return {
      ...nodeSummary(root),
      children: root.childIds,
      ...(root.warnings && { warnings: root.warnings }),
      ...(siblings.length > 0 && { siblings: siblings.map(nodeSummary) })
    }
  }
})
