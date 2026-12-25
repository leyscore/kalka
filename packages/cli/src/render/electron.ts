import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  computeContentBounds,
  renderNodesToHTML,
  type IOContext,
  type NodeRasterRequest
} from '@kalka/core/io'

import { renderHost } from './host/session'

/** How long one image or PDF may take to draw before the export falls back to CanvasKit. */
const RENDER_TIMEOUT = 120_000

type PageRequest = Pick<NodeRasterRequest, 'graph' | 'nodeIds' | 'background'> & {
  scale: number
  format: 'PNG' | 'JPG' | 'PDF'
  quality?: number
}

/**
 * The page moved so the image starts where the layers' ink does. The page draws the layers from
 * the corner of their boxes, but shadows, outer strokes and overflowing children can reach above
 * or left of them, which the image includes: without the move they would be cut off and the
 * layers drawn too high or too far left.
 */
function placedInBounds(
  html: string,
  request: Pick<PageRequest, 'graph' | 'nodeIds'>,
  bounds: { minX: number; minY: number }
): string {
  let minX = Infinity
  let minY = Infinity
  for (const id of request.nodeIds) {
    const node = request.graph.getNode(id)
    if (!node) continue
    const parent = node.parentId ? request.graph.getAbsolutePosition(node.parentId) : { x: 0, y: 0 }
    minX = Math.min(minX, parent.x + node.x)
    minY = Math.min(minY, parent.y + node.y)
  }
  const dx = Number.isFinite(minX) ? minX - bounds.minX : 0
  const dy = Number.isFinite(minY) ? minY - bounds.minY : 0
  if (dx === 0 && dy === 0) return html
  const style = `<style>body{position:relative;left:${dx}px;top:${dy}px}</style>`
  return html.replace('</head>', `${style}</head>`)
}

/**
 * Draws layers as the canvas draws them: the standalone HTML export of the layers, with the font
 * files the canvas draws with beside it, painted by Chromium in Kalka's render host, an Electron
 * process that shows no window. Null when there is no Electron, or the render fails, so the export uses CanvasKit.
 */
async function renderWithElectron(request: PageRequest): Promise<Uint8Array | null> {
  if (process.env.KALKA_RENDERER === 'canvaskit') return null
  const bounds = computeContentBounds(request.graph, [...request.nodeIds])
  const host = renderHost()
  if (!bounds || !host) return null

  const dir = await mkdtemp(join(tmpdir(), 'kalka-render-'))
  try {
    const { html, assets } = await renderNodesToHTML(
      request.graph,
      [...request.nodeIds],
      {
        html: 'standalone',
        assets: 'external',
        fonts: 'loaded',
        pretty: false,
        // An image snaps strokes to device pixels; a PDF keeps them as drawn.
        hairlineScale: request.format === 'PDF' ? undefined : request.scale
      },
      'page.html'
    )
    await writeFile(join(dir, 'page.html'), placedInBounds(html, request, bounds))
    for (const asset of assets) {
      const path = join(dir, asset.path)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, asset.content)
    }
    const output = join(dir, `out.${request.format.toLowerCase()}`)
    const answer = host.request(
      {
        type: 'render',
        file: join(dir, 'page.html'),
        output,
        width: Math.max(1, Math.ceil(bounds.maxX - bounds.minX)),
        height: Math.max(1, Math.ceil(bounds.maxY - bounds.minY)),
        scale: request.scale,
        format: request.format,
        quality: request.quality,
        background: request.background
      },
      RENDER_TIMEOUT
    )
    // `too-large` when the image cannot be captured in one piece.
    if (answer?.result !== 'written') return null
    return new Uint8Array(await readFile(output))
  } catch {
    return null
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Prints with Chromium, the only way to a PDF here: the app's other one needs a web page. */
async function printWithElectron(request: Omit<PageRequest, 'scale' | 'format'>) {
  const printed = await renderWithElectron({ ...request, scale: 1, format: 'PDF' })
  if (printed || !computeContentBounds(request.graph, [...request.nodeIds])) return printed
  throw new Error(
    'A PDF needs the Kalka app. Open the document there and leave its path out of the command, or export an SVG or a PNG.'
  )
}

/** The CLI's export context: images and PDF through the render host, CanvasKit as fallback for images. */
export function electronRenderContext(): Pick<IOContext, 'rasterize' | 'printPDF'> {
  return {
    rasterize: (request) =>
      request.format === 'WEBP'
        ? Promise.resolve(null)
        : renderWithElectron({ ...request, format: request.format }),
    printPDF: printWithElectron
  }
}
