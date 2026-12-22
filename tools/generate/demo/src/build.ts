import { SkiaRenderer } from '@kalka/core/canvas'
import { exportFigFile, initCanvasKit } from '@kalka/core/io'
import { computeAllLayouts, installTextMeasurer } from '@kalka/core/layout'
import { fontManager, prepareGraphFonts } from '@kalka/core/text'
import { SceneGraph } from '@kalka/scene-graph'

import { drawAnnouncements } from './document/announcement.ts'
import { drawComponents } from './document/components.ts'
import { drawControls } from './document/controls.tsx'
import { drawPaint } from './document/paint.ts'
import { drawTypography } from './document/typography.ts'
import { addDemoVariables } from './document/variables.ts'

const LEFT = 60
const GAP = 64

/** Fills the first page: announcements, then the components that follow them. */
async function drawFirstPage(graph: SceneGraph, pageId: string): Promise<void> {
  const announcements = await drawAnnouncements(graph, pageId)
  graph.updateNode(announcements.id, { x: LEFT, y: LEFT })
  computeAllLayouts(graph, pageId)
  const height = graph.getNode(announcements.id)?.height ?? 0
  const components = await drawComponents(graph, pageId)
  graph.updateNode(components.id, { x: LEFT, y: LEFT + height + GAP })
  addDemoVariables(graph)
}

const PAGES: Record<string, (graph: SceneGraph, pageId: string) => Promise<void>> = {
  '01 · Components & variables': drawFirstPage,
  '02 · Typography': drawTypography,
  '03 · Paint & effects': drawPaint,
  '04 · Controls': drawControls
}

/** Draws pages in a new document, laid out with the metrics of the fonts that they use. */
export async function drawPages(pages: typeof PAGES) {
  const ck = await initCanvasKit()
  const surface = ck.MakeSurface(1, 1)
  if (!surface) throw new Error('CanvasKit has no surface to measure text on')
  const renderer = new SkiaRenderer(ck, surface)
  await renderer.loadFonts()
  const uninstall = installTextMeasurer((node, width) => renderer.measureTextNode(node, width))
  try {
    for (const style of ['Regular', 'Medium', 'SemiBold', 'Bold'])
      await fontManager.loadFont('Inter', style)

    const graph = new SceneGraph()
    const [first] = graph.getPages()
    const drawn: string[] = []
    for (const [index, name] of Object.keys(pages).entries()) {
      if (index === 0) graph.updateNode(first.id, { name })
      drawn.push(index === 0 ? first.id : graph.addPage(name).id)
    }
    for (const [index, drawPage] of Object.values(pages).entries())
      await drawPage(graph, drawn[index])
    await prepareGraphFonts(graph, drawn)
    for (const page of drawn) computeAllLayouts(graph, page)
    return { graph, bytes: await exportFigFile(graph, { ck, renderer }) }
  } finally {
    uninstall()
  }
}

/** The document of the browser tests, as `/demo?fixture` opens it. */
export async function buildFixture(): Promise<Uint8Array> {
  const { bytes } = await drawPages(PAGES)
  return bytes
}
