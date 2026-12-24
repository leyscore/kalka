import * as v from 'valibot'

import type { FigmaAPI } from '#core/figma-api'
import { codeLayer, layerCode } from '#core/tools/html/code'
import type { HTMLImageReference } from '#core/tools/html/images'
import { nodeIdInput, oneOf } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

const MAX_HTML_LENGTH = 16_000

/**
 * A layer and its children as the HTML agents read and edit: each element marked with its layer
 * id, images named by reference rather than embedded. A layer of a page kept as it was written is
 * that code, with the style sheets of its page.
 */
export async function layerHTML(
  figma: FigmaAPI,
  id: string,
  style: 'inline' | 'tailwind'
): Promise<{ html: string; images: HTMLImageReference[]; pageCSS?: string }> {
  const [{ renderNodesToHTML }, { referenceHTMLImages }] = await Promise.all([
    import('#core/io/formats/html'),
    import('#core/tools/html/images')
  ])
  const written = style === 'inline' ? codeLayer(figma.graph, id) : null
  const code = written && layerCode(figma.graph, written)
  if (code) return { ...code, ...referenceHTMLImages(figma.graph, code.html) }
  const rendered = await renderNodesToHTML(figma.graph, [id], {
    html: 'fragment',
    style,
    sourceIds: true
  })
  return referenceHTMLImages(figma.graph, rendered.html)
}

export const getHTML = defineTool({
  name: 'get_html',
  description:
    'Get a layer and its children as HTML with CSS, the same code Kalka exports, each element marked with its layer id in data-kalka-node-id. style "inline" puts CSS on each element; "tailwind" uses Tailwind classes. Images are not embedded: each is a kalka-image:<hash> reference, listed in images with its type, pixel size and byte length. write_html accepts these references back as the same images; to see one, call export_image with the id of the element that shows it.',
  requiresCanvasKit: false,
  execution: RUN.readAsync,
  input: v.strictObject({
    id: nodeIdInput,
    style: v.optional(oneOf(['inline', 'tailwind'], 'CSS form'), 'inline')
  }),
  execute: async (figma, { id, style }) => {
    const node = figma.getNodeById(id)
    if (!node) return notFound(id)
    const { html, images, pageCSS } = await layerHTML(figma, id, style)
    const imageList = {
      ...(images.length > 0 && { images }),
      ...(pageCSS && { page_css: pageCSS.slice(0, MAX_HTML_LENGTH) })
    }
    if (html.length > MAX_HTML_LENGTH) {
      return {
        id,
        name: node.name,
        html: html.slice(0, MAX_HTML_LENGTH),
        truncated: true,
        totalLength: html.length,
        ...imageList
      }
    }
    return { id, name: node.name, html, ...imageList }
  }
})
