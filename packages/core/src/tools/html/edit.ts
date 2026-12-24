import * as v from 'valibot'

import { findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'
import { codePlace, writeCode } from '#core/tools/html/code'
import { withRemoteFiles } from '#core/tools/html/remote'
import { nodeIdInput, text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

import { layerHTML } from './read'
import { writeHTML } from './write'

/** How often `find` occurs in `text`, without overlaps. */
function occurrences(text: string, find: string): number {
  return text.split(find).length - 1
}

/**
 * A small change to a layer's HTML without resending all of it: an exact find and replace in the
 * HTML `get_html` gives, written back in the layer's place. A whole rewrite costs the agent the
 * whole markup and risks changing what it did not mean to.
 */
export const editHTML = defineTool({
  name: 'edit_html',
  description:
    'Change part of a layer with an exact find and replace in its HTML, as get_html returns it (inline style): copy, a color, one element, a spacing value. find must occur exactly once: include enough surrounding markup to make it unique. The layer is rewritten in place, so its layers get new ids, listed in layers. Prefer it to resending the whole section with write_html for small changes.',
  requiresCanvasKit: false,
  execution: RUN.editAsync,
  input: v.strictObject({
    id: nodeIdInput,
    find: v.pipe(v.string(), v.minLength(1), v.description('Exact text to find, once')),
    replace: text('Text to put in its place')
  }),
  execute: async (figma, { id, find, replace }) => {
    const node = figma.getNodeById(id)
    if (!node) return notFound(id)
    const { html } = await layerHTML(figma, id, 'inline')
    const count = occurrences(html, find)
    if (count === 0)
      return { error: 'find does not occur in the layer’s HTML. Call get_html to see it as it is.' }
    if (count > 1)
      return {
        error: `find occurs ${count} times: include more surrounding markup so it occurs once.`
      }
    const { html: edited } = await withRemoteFiles(figma.graph, {
      html: html.replace(find, () => replace)
    })
    const layers = codePlace(figma.graph, { replace: id })
      ? await writeCode(figma.graph, { replace: id }, edited)
      : null
    if (layers) {
      const pageId = findPageId(figma.graph, layers[0]?.id ?? id)
      if (pageId) computeAllLayouts(figma.graph, pageId)
      return { layers: layers.map(({ id, name, type }) => ({ id, name, type })) }
    }
    return writeHTML.execute(figma, { html: edited, replace_id: id })
  }
})
