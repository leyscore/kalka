import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'
import { figPopulationWorker, type FigPopulationWorker } from '#core/kiwi/fig/population/client'
import { isReaderPagePending, recoverReaderPage } from '#core/kiwi/fig/session/document-state'
import { computeAllLayouts, getLayoutEngine, presentsPages } from '#core/layout'

import { bringFirstFonts, bringFonts, fontsArrived } from './arriving-fonts'
import { loadLayerFonts } from './fonts'

export interface PageSwitchProgress {
  phase: 'populating-page' | 'resolving-fonts' | 'resolving-fallbacks' | 'layout'
  detail?: string
  completed?: number
  total?: number
}

export interface PreparePageOptions {
  onProgress?: (progress: PageSwitchProgress) => void
  signal?: AbortSignal
  /**
   * The canvas the page is shown on lays it out as its layers load, as the DOM canvas does with
   * each page it shows, so the page needs no layout first.
   */
  laidOutOnCanvas?: boolean
  /**
   * Show the layers a large page has loaded so far rather than wait for the rest of them, which
   * `streamPageLayers` then adds a few artboards at a time.
   */
  partial?: boolean
}

export interface PreparedPage {
  pageId: string
  generation: number
}

/** Brings pages into the document: their layers from the file they were opened from, then the fonts and layout those need. */
export function createPageLoading(ctx: EditorContext) {
  /** The worker that reads pages, and what has been asked of it; replaced with the document. */
  let source: { worker?: FigPopulationWorker } = {}
  /** Counts page switches: one that starts supersedes those still in progress. */
  let generation = 0
  // Off-screen preparations per document, shared by concurrent callers and kept once they
  // succeed. Later edits lay out their own scope, as they do on the page on screen.
  const offscreen = new WeakMap<SceneGraph, Map<string, Promise<boolean>>>()

  const pageNamed = (pageId: string): SceneNode | undefined => {
    const node = ctx.graph.getNode(pageId)
    return node?.type === 'CANVAS' ? node : undefined
  }
  const layerIds = (pageId: string) => ctx.graph.getChildren(pageId).map(({ id }) => id)

  /** What reads the pages that are left, while there is such a worker. */
  const pageWorker = () => (source.worker = figPopulationWorker(ctx.graph))

  /**
   * Loads a page's layers, through the worker or, once it can no longer, here. Tells whether it
   * added any; null when the document was replaced or `superseded` meanwhile.
   */
  async function populate(
    pageId: string,
    signal?: AbortSignal,
    superseded: () => boolean = () => false
  ): Promise<boolean | null> {
    signal?.throwIfAborted()
    const asked = source
    const worker = pageWorker()
    const added = worker ? await worker.populate(pageId, signal) : null
    signal?.throwIfAborted()
    if (source !== asked || superseded()) return null
    if (added !== null) return added
    worker?.terminate()
    source.worker = undefined
    return isReaderPagePending(ctx.graph, pageId) && recoverReaderPage(ctx.graph, pageId)
  }

  /**
   * Loads the fonts of a page about to be shown. Its first artboards, on a canvas that draws them
   * again as each font arrives, do not wait for those that take long.
   */
  function loadPageFonts(page: SceneNode, isFirstPart: boolean, options: PreparePageOptions) {
    const redraws = options.laidOutOnCanvas === true || presentsPages(ctx.graph)
    const load = isFirstPart && redraws ? bringFirstFonts : loadLayerFonts
    return load(ctx, page.name, layerIds(page.id), options)
  }

  /**
   * Loads what a page needs to be shown. Null when it is no page, or when another switch started
   * before this one was ready.
   */
  async function preparePage(
    pageId: string,
    options: PreparePageOptions = {}
  ): Promise<PreparedPage | null> {
    const page = pageNamed(pageId)
    if (!page) return null
    const { onProgress, signal } = options
    const prepared = { pageId, generation: ++generation }
    const superseded = () => prepared.generation !== generation
    signal?.throwIfAborted()

    onProgress?.({ phase: 'populating-page', detail: page.name })
    // A page that has loaded some of its artboards can show them while the rest load.
    const showLoaded =
      options.partial === true &&
      isReaderPagePending(ctx.graph, pageId) &&
      layerIds(pageId).length > 0
    const populated = showLoaded || (await populate(pageId, signal, superseded))
    if (populated === null || superseded()) return null

    await loadPageFonts(page, showLoaded, options)
    signal?.throwIfAborted()
    if (superseded()) return null
    // A page shown on a canvas is laid out each time it is shown; CanvasKit may not have loaded
    // behind a DOM canvas, whose layout engine is installed. Headless, only a new page is. A
    // canvas that lays the page out as it shows it needs no layout before.
    const laysOut = ctx.getRenderer() || getLayoutEngine() || populated
    if (laysOut && !options.laidOutOnCanvas && !presentsPages(ctx.graph)) {
      onProgress?.({ phase: 'layout', detail: page.name })
      ctx.graph.applyDerivedLayoutDuring(() => computeAllLayouts(ctx.graph, pageId))
    }
    signal?.throwIfAborted()
    return superseded() ? null : prepared
  }

  /**
   * Loads a page's layers so they can be searched, without fonts, layout, or switching to
   * it — and without superseding a page switch the user has in progress.
   */
  async function loadPageNodes(pageId: string): Promise<void> {
    if (pageNamed(pageId)) await populate(pageId)
  }

  async function prepareOffscreen(graph: SceneGraph, page: SceneNode): Promise<boolean> {
    const populated = await populate(page.id)
    if (populated === null || graph !== ctx.graph) return false
    await loadLayerFonts(ctx, page.name, layerIds(page.id), {})
    if (graph !== ctx.graph) return false
    graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, page.id))
    return true
  }

  /**
   * Loads a page's layers with their fonts and layout, ready to render, without switching to
   * it or superseding a page switch in progress. False when the document was closed or
   * replaced first. The page on screen already was prepared, when it was shown.
   */
  async function preparePageNodes(pageId: string): Promise<boolean> {
    const { graph } = ctx
    const page = pageNamed(pageId)
    if (!page) return false
    if (pageId === ctx.state.currentPageId) return true
    const preparations = offscreen.get(graph) ?? new Map<string, Promise<boolean>>()
    offscreen.set(graph, preparations)
    let preparation = preparations.get(pageId)
    if (!preparation) {
      preparation = prepareOffscreen(graph, page)
      preparations.set(pageId, preparation)
    }
    let ready = false
    try {
      ready = await preparation
      return ready
    } finally {
      // A failed or superseded preparation is retried by the next caller.
      if (!ready && preparations.get(pageId) === preparation) preparations.delete(pageId)
    }
  }

  /** Fonts and, where the canvas does not lay layers out itself, layout for new top-level layers. */
  async function prepareAddedLayers(graph: SceneGraph, pageId: string, ids: string[]) {
    const page = graph.getNode(pageId)
    if (!page || ids.length === 0) return
    // The canvas draws them now, and again as each font arrives.
    if (presentsPages(graph)) {
      bringFonts(ctx, page.name, ids)
      return
    }
    await loadLayerFonts(ctx, page.name, ids, {})
    if (graph !== ctx.graph) return
    if (!ctx.getRenderer() && !getLayoutEngine()) return
    graph.applyDerivedLayoutDuring(() => {
      for (const id of ids) computeAllLayouts(graph, id)
    })
  }

  /**
   * Adds the rest of a page shown before all its layers loaded, a few artboards at a time, each
   * with its fonts and layout, so the canvas fills in while the person already works. A canvas
   * that lays pages out itself shows them before their fonts are there. Without
   * the worker, or once an edit retired it, the rest loads on the main thread in one go.
   */
  async function streamPageLayers(pageId: string, signal?: AbortSignal): Promise<void> {
    const { graph } = ctx
    let whole = false
    while (!whole && graph === ctx.graph && isReaderPagePending(graph, pageId)) {
      signal?.throwIfAborted()
      const shown = new Set(layerIds(pageId))
      const step = await pageWorker()?.populateStep(pageId, signal)
      if (graph !== ctx.graph) return
      if (!step) await populate(pageId, signal)
      if (graph !== ctx.graph) return
      const added = layerIds(pageId).filter((id) => !shown.has(id))
      await prepareAddedLayers(graph, pageId, added)
      ctx.requestRender()
      whole = !step || step.complete
    }
    await fontsArrived(graph)
  }

  /** Advances whenever a page switch starts, so a caller can tell it was overtaken. */
  const pageSwitchCount = () => generation

  /** Gives up what is loading, as the document it belongs to has been replaced. */
  function reset() {
    generation++
    source.worker?.terminate()
    source = {}
  }

  return {
    loadPageNodes,
    preparePageNodes,
    streamPageLayers,
    pageSwitchCount,
    preparePage,
    reset
  }
}
