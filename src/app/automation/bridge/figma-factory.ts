import { FigmaAPI } from '@kalka/core/figma-api'
import { createCanvasKitRasterCodec } from '@kalka/core/io/formats/raster'
import { loadDocumentFont } from '@kalka/core/text'

import { renderAutomationImage } from '@/app/automation/bridge/export-handlers'
import type { EditorStore } from '@/app/editor/active-store'
import { listFamilies, listFonts, loadFont } from '@/app/editor/fonts'
import '@/app/editor/page-files/read'

/** Makes the `figma` of a document for a call on `pageId`, the page on screen by default. */
export type FigmaFactory = (store: EditorStore, pageId?: string) => FigmaAPI

function useRenderer(api: FigmaAPI, { renderer }: EditorStore): void {
  api.setRenderer(renderer ?? null)
  if (renderer) api.rasterCodec = createCanvasKitRasterCodec(renderer.ck)
}

/**
 * Loads CanvasKit for a tool call and gives it to `api`: grouping, booleans, flattening and
 * comparing images compute with Skia. HTML and inspection tools can skip this preparation.
 */
export async function attachCanvasKit(store: EditorStore, api: FigmaAPI): Promise<void> {
  await store.loadCanvasKit()
  useRenderer(api, store)
}

/** What the canvas shows, as Figma describes a view: the point in its middle, and the zoom. */
function shownView({ state, getViewportSize }: EditorStore) {
  const { panX, panY, zoom } = state
  const { width, height } = getViewportSize()
  const middle = (extent: number, pan: number) => (extent / 2 - pan) / zoom
  return { zoom, center: { x: middle(width, panX), y: middle(height, panY) } }
}

/** Every style of the fonts on this computer, and the regular one of those that can be fetched. */
async function availableFonts() {
  const [installed, offered] = await Promise.all([listFonts(), listFamilies()])
  const styles = new Map(offered.map(({ family }) => [family, ['Regular']]))
  for (const { family } of installed) styles.delete(family)
  const fetchable = Array.from(styles, ([family, names]) => ({ family, styles: names }))
  return [...installed, ...fetchable].flatMap(({ family, styles: names }) =>
    names.map((style) => ({ fontName: { family, style } }))
  )
}

export const makeFigmaFromStore: FigmaFactory = (store, pageId = store.state.currentPageId) => {
  const { graph, state } = store
  const api = new FigmaAPI(graph)
  useRenderer(api, store)
  api.theme = state.theme ?? 'light'
  api.icons = store.iconProvider
  api.viewSize = store.getViewportSize
  api.viewport = shownView(store)

  const page = api.wrapNode(pageId)
  api.currentPage = page
  // The run may be on a page nobody is looking at, where nothing is selected.
  const selected = pageId === state.currentPageId ? [...state.selectedIds] : []
  api.currentPage.selection = selected.flatMap((id) => api.getNodeById(id) ?? [])

  // What a tool or script then sets is shown, unless it is about a page that is not on screen.
  const onScreen = () => api.currentPageId === state.currentPageId
  api.onViewChange = ({ x, y, zoom }) => {
    if (onScreen()) store.centerOn(x, y, zoom)
  }
  api.onSelectionChange = (ids) => {
    if (onScreen()) store.select(ids)
  }

  api.listAvailableFontsAsync = availableFonts
  api.loadFontAsync = async ({ family, style }) => {
    await loadDocumentFont(graph, family, style, loadFont).catch(() => null)
  }
  api.exportImage = (nodeIds, { scale = 1, format = 'PNG', pageId: from = pageId }) =>
    renderAutomationImage(store, nodeIds, scale, format, from)
  return api
}
