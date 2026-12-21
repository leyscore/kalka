import { isPlainObject } from 'es-toolkit'
import * as v from 'valibot'

import type { SceneGraph } from '@kalka/scene-graph'

import type { FigmaAPI } from '#core/figma-api'
import { createLinter } from '#core/lint'
import { layerLine } from '#core/tools/document-summary'
import { nodeIdInput } from '#core/tools/input'
import { defineTool } from '#core/tools/schema'
import { exportImage, rasterScaleInputs } from '#core/tools/vector/export'

/** How many layers and problems come with a picture; more would cost more than they save. */
const MAX_LAYERS = 80
const MAX_ISSUES = 12

/**
 * The layers of `rootIds` as an indented outline, so a fix can name the layer it sees without
 * reading the tree. When there are too many, the deepest are left out.
 */
function layerOutline(graph: SceneGraph, rootIds: readonly string[]) {
  const layers = rootIds.flatMap((id) => {
    const root = graph.getNode(id)
    return root ? [{ node: root, depth: 0 }, ...graph.flattenTree(id, 1)] : []
  })
  const visible = layers.filter(({ node }) => node.visible)
  const kept = new Set(visible.toSorted((a, b) => a.depth - b.depth).slice(0, MAX_LAYERS))
  const lines = visible
    .filter((layer) => kept.has(layer))
    .map(({ node, depth }) => `${' '.repeat(depth)}${layerLine(node)}`)
  const left = visible.length - lines.length
  return { layers: lines, ...(left > 0 ? { deeper_layers_not_listed: left } : {}) }
}

/** The errors and warnings the lint finds in `rootIds`, each with the layer to fix. */
function lintFindings(figma: FigmaAPI, rootIds: string[]) {
  const { messages } = createLinter({ preset: 'recommended' }).lintGraph(figma.graph, rootIds)
  const serious = [
    ...messages.filter((message) => message.severity === 'error'),
    ...messages.filter((message) => message.severity === 'warning')
  ]
  const left = serious.length - MAX_ISSUES
  return {
    issues: serious
      .slice(0, MAX_ISSUES)
      .map(
        ({ nodeId, nodeName, ruleId, message }) => `${nodeId} ${nodeName}: ${message} (${ruleId})`
      ),
    ...(left > 0 ? { more_issues: left } : {})
  }
}

export const getScreenshot = defineTool({
  name: 'get_screenshot',
  description:
    'See a layer as it looks: a PNG of the layer, or of the whole current page when no id is given, with the lint errors and warnings and an outline of its layers (id, name, size). One call after writing is the whole check: the next call can fix what it shows, with no lint or tree read between.',
  execution: { kind: 'async', mutation: 'none' },
  output: 'file',
  exposure: { webmcp: false },
  input: v.strictObject({
    id: v.optional(nodeIdInput),
    ...rasterScaleInputs
  }),
  execute: async (figma, { id, scale, maxEdge }) => {
    const image = await exportImage.execute(figma, {
      ids: id ? [id] : undefined,
      format: 'PNG',
      scale,
      maxEdge
    })
    if (!isPlainObject(image) || !('base64' in image)) return image
    const rootIds = id ? [id] : figma.currentPage.children.map((node) => node.id)
    return { ...image, ...lintFindings(figma, rootIds), ...layerOutline(figma.graph, rootIds) }
  }
})
