import type { NodeRasterRequest } from '@kalka/core/io'
import { writtenArtboard } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'
import type { RasterDocument } from '@kalka/vue'

/** Past this many pixels on a side, or in all, a canvas stays empty. */
const MAX_EDGE = 16_384
const MAX_AREA = 2 ** 28
const DEFAULT_QUALITY = 92
const MIME = { PNG: 'image/png', JPG: 'image/jpeg', WEBP: 'image/webp' } as const
/** What the address of an SVG image begins with, before its code. */
export const SVG_ADDRESS = 'data:image/svg+xml;charset=utf-8,'
const SVG = 'http://www.w3.org/2000/svg'
/** Only Chromium is known to draw a page inside an image as it draws the page itself. */
export const isChromium = () => /Chrom(?:e|ium)\//.test(navigator.userAgent)

/** Whether these layers are part of a page drawn from its code, which Skia only comes close to. */
export function isFromCode({
  graph,
  nodeIds
}: Pick<NodeRasterRequest, 'graph' | 'nodeIds'>): boolean {
  return nodeIds.some((id) => {
    const node = graph.getNode(id)
    return node !== undefined && Boolean(writtenArtboard(graph, node)?.written)
  })
}

/** Lays `page` out in a frame out of sight, as its styles depend on its width, for `use`. */
export async function laidOut<T>(
  { html, width, height }: RasterDocument,
  use: (page: Document) => T | Promise<T>
): Promise<T | null> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.style.cssText = `position:fixed;left:-99999px;top:0;border:0;width:${width}px;height:${height}px;visibility:hidden`
  frame.srcdoc = html
  try {
    await new Promise((resolve) => {
      frame.addEventListener('load', resolve, { once: true })
      document.body.append(frame)
    })
    return frame.contentDocument && (await use(frame.contentDocument))
  } finally {
    frame.remove()
  }
}

/**
 * The page as an SVG image that holds it. There the page's `<html>` is no longer the root: what
 * the page says of `:root` is said of it too, and `rem` is measured from the SVG.
 */
export function pageImage(page: Document, width: number, height: number): string | null {
  // An image draws no page within the page.
  const root = page.documentElement
  const view = page.defaultView
  if (!view || page.querySelector('iframe')) return null
  const { fontSize } = view.getComputedStyle(root)
  for (const style of page.querySelectorAll('style')) {
    style.innerHTML = style.innerHTML.replace(/:root(?![\w-])/g, ':is(:root,html)')
  }
  // Without scripts, as an image is drawn, a page shows what it keeps for browsers that have none.
  for (const element of page.querySelectorAll('meta,noscript')) element.remove()
  const still = page.createElement('style')
  still.textContent = '*{scrollbar-width:none!important}'
  page.head.append(still)
  root.style.setProperty('font-size', fontSize, 'important')
  root.style.setProperty('display', 'flow-root', 'important')
  const xml = new XMLSerializer().serializeToString(root)
  return `<svg xmlns="${SVG}" width="${width}" height="${height}" style="font-size:${fontSize}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`
}

/**
 * Draws a standalone page with the browser the app runs in: an image that holds the page, on a
 * canvas. Null where the browser cannot, or for an image too large.
 */
export async function drawInPage(
  page: RasterDocument,
  { scale, format, quality = DEFAULT_QUALITY, background }: Omit<NodeRasterRequest, 'graph'>
): Promise<Uint8Array | null> {
  const width = Math.max(1, Math.round(page.width * scale))
  const height = Math.max(1, Math.round(page.height * scale))
  if (!isChromium() || Math.max(width, height) > MAX_EDGE || width * height > MAX_AREA) return null
  const svg = await laidOut(page, (laid) => pageImage(laid, page.width, page.height))
  if (!svg) return null
  const image = new Image()
  // From a `blob:` address, the canvas could no longer be read.
  image.src = SVG_ADDRESS + encodeURIComponent(svg)
  await image.decode()

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  if (background || format === 'JPG') {
    context.fillStyle = background ? colorToCSS(background) : 'white'
    context.fillRect(0, 0, width, height)
  }
  context.drawImage(image, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, MIME[format], quality / 100)
  })
  return blob && new Uint8Array(await blob.arrayBuffer())
}
