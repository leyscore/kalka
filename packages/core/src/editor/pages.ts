import { limitAsync } from 'es-toolkit/promise'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import {
  getPageBackgrounds,
  getPageColor,
  setDefaultPageBackground,
  setPageBackgrounds
} from '#core/figma-api/page-backgrounds'
import {
  canUseFigPopulationWorker,
  createFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import { isReaderPagePending, recoverReaderPage } from '#core/kiwi/fig/session/document-state'
import { computeAllLayouts, getLayoutEngine, presentsPages } from '#core/layout'
import { fontManager } from '#core/text/fonts'
import { cssFontFamily } from '#core/text/inter'
import { collectGraphFontRequirements } from '#core/text/requirements'
import { missingGraphFontScripts } from '#core/text/resolved-requirements'

import { restoreSubtree, snapshotSubtree } from './history/subtree'
import { createPageViewportStore } from './page-viewports'
import type { EditorContext } from './types'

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

export type SwitchPageOptions = PreparePageOptions

function throwIfAborted(signal?: AbortSignal): void {
  signal?.throwIfAborted()
}

const MAX_CONCURRENT_FONT_LOADS = 4
export function createPageActions(ctx: EditorContext) {
  const pageViewportStore = createPageViewportStore(ctx)
  function syncPageColor() {
    ctx.state.pageColor = getPageColor(ctx.graph.getNode(ctx.state.currentPageId))
  }
  syncPageColor()
  ctx.onEditorEvent('graph:replaced', syncPageColor)
  ctx.onEditorEvent('node:updated', (id, changes) => {
    if (id === ctx.state.currentPageId && changes.source) syncPageColor()
  })
  let populationWorkerInstance: ReturnType<typeof createFigPopulationWorker> | undefined
  let populationWorkerGeneration = 0
  let pageSwitchGeneration = 0
  // Off-screen preparations per document, shared by concurrent callers and kept once they
  // succeed. Later edits lay out their own scope, as they do on the page on screen.
  const offscreenPreparations = new WeakMap<SceneGraph, Map<string, Promise<boolean>>>()

  function populationWorker() {
    if (!canUseFigPopulationWorker(ctx.graph)) return null
    populationWorkerInstance ??= createFigPopulationWorker(ctx.graph)
    return populationWorkerInstance
  }

  /** `switchGeneration` is null for a lookup, which no page switch can supersede. */
  async function populatePage(
    pageId: string,
    switchGeneration: number | null,
    signal?: AbortSignal
  ): Promise<boolean | null> {
    throwIfAborted(signal)
    const worker = populationWorker()
    const workerGeneration = populationWorkerGeneration
    const workerResult = worker ? await worker.populate(pageId, signal) : null
    throwIfAborted(signal)
    if (
      workerGeneration !== populationWorkerGeneration ||
      (switchGeneration !== null && switchGeneration !== pageSwitchGeneration)
    ) {
      return null
    }
    if (workerResult !== null) return workerResult
    worker?.terminate()
    populationWorkerInstance = undefined
    if (isReaderPagePending(ctx.graph, pageId)) {
      return recoverReaderPage(ctx.graph, pageId)
    }
    return false
  }

  async function resolvePageFonts(
    pageId: string,
    pageName: string,
    options: PreparePageOptions,
    childIds = ctx.graph.getChildren(pageId).map((node) => node.id)
  ): Promise<void> {
    const toLoad = fontManager.collectFontKeys(ctx.graph, childIds)
    const requirements = collectGraphFontRequirements(ctx.graph, childIds)
    options.onProgress?.({
      phase: 'resolving-fonts',
      detail: pageName,
      completed: 0,
      total: toLoad.length
    })
    fontManager.blockNodesUntilFontsResolve(childIds)
    try {
      let completedFaces = 0
      const loadFace = limitAsync(async ([family, style]: [string, string]) => {
        throwIfAborted(options.signal)
        const result = await ctx.loadFont(family, style, requirements.characters, options.signal)
        throwIfAborted(options.signal)
        completedFaces++
        options.onProgress?.({
          phase: 'resolving-fonts',
          detail: `${cssFontFamily(family)} ${style}`,
          completed: completedFaces,
          total: toLoad.length
        })
        return result
      }, MAX_CONCURRENT_FONT_LOADS)
      const results = await Promise.all(toLoad.map(loadFace))
      throwIfAborted(options.signal)
      const requiredFallbacks = missingGraphFontScripts(requirements)
      options.onProgress?.({
        phase: 'resolving-fallbacks',
        detail: pageName,
        completed: 0,
        total: requiredFallbacks.length
      })
      const fallbacks = await fontManager.ensureFallbackPack(
        requiredFallbacks,
        requirements.characters,
        options.signal
      )
      throwIfAborted(options.signal)
      options.onProgress?.({
        phase: 'resolving-fallbacks',
        detail: pageName,
        completed: requiredFallbacks.length,
        total: requiredFallbacks.length
      })
      const facesReady = results.every((result) => result !== null)
      const fallbacksReady = requiredFallbacks.every(
        (script) => (fallbacks[script]?.length ?? 0) > 0
      )
      if (facesReady && fallbacksReady) {
        for (const node of requirements.nodes)
          if (node.type === 'TEXT') ctx.graph.setNodeFieldsRaw(node.id, { textPicture: null })
      }
    } finally {
      fontManager.unblockNodes(childIds)
      ctx.getRenderer()?.invalidateAllPictures()
    }
  }

  async function preparePage(
    pageId: string,
    options: PreparePageOptions = {}
  ): Promise<PreparedPage | null> {
    const page = ctx.graph.getNode(pageId)
    if (page?.type !== 'CANVAS') return null
    const generation = ++pageSwitchGeneration
    throwIfAborted(options.signal)

    options.onProgress?.({ phase: 'populating-page', detail: page.name })
    // A page that has loaded some of its artboards can show them while the rest load.
    const showLoaded =
      options.partial === true &&
      isReaderPagePending(ctx.graph, pageId) &&
      ctx.graph.getChildren(pageId).length > 0
    const populated = showLoaded ? true : await populatePage(pageId, generation, options.signal)
    if (populated === null || generation !== pageSwitchGeneration) return null

    await resolvePageFonts(pageId, page.name, options)
    throwIfAborted(options.signal)
    if (generation !== pageSwitchGeneration) return null
    // A page shown on a canvas is laid out each time it is shown; CanvasKit may not have loaded
    // behind a DOM canvas, whose layout engine is installed. Headless, only a new page is. A
    // canvas that lays the page out as it shows it needs no layout before.
    const laidOutOnCanvas = options.laidOutOnCanvas || presentsPages(ctx.graph)
    if ((ctx.getRenderer() || getLayoutEngine() || populated) && !laidOutOnCanvas) {
      options.onProgress?.({ phase: 'layout', detail: page.name })
      ctx.graph.applyDerivedLayoutDuring(() => computeAllLayouts(ctx.graph, pageId))
    }
    throwIfAborted(options.signal)
    return generation === pageSwitchGeneration ? { pageId, generation } : null
  }

  function commitPageSwitch(prepared: PreparedPage): boolean {
    if (prepared.generation !== pageSwitchGeneration) return false
    const page = ctx.graph.getNode(prepared.pageId)
    if (page?.type !== 'CANVAS') return false

    pageViewportStore.saveCurrentPageViewport()
    const previousPageId = ctx.state.currentPageId
    ctx.state.currentPageId = prepared.pageId
    ctx.state.enteredContainerId = null
    ctx.setSelectedIds(new Set())
    pageViewportStore.restorePageViewport(prepared.pageId)
    if (previousPageId !== prepared.pageId) {
      ctx.emitEditorEvent('page:changed', prepared.pageId, previousPageId)
    }
    ctx.requestRender()
    return true
  }

  /**
   * Loads a page's layers so they can be searched, without fonts, layout, or switching to
   * it — and without superseding a page switch the user has in progress.
   */
  async function loadPageNodes(pageId: string): Promise<void> {
    if (ctx.graph.getNode(pageId)?.type === 'CANVAS') await populatePage(pageId, null)
  }

  async function prepareOffscreenPage(graph: SceneGraph, page: SceneNode): Promise<boolean> {
    const populated = await populatePage(page.id, null)
    if (populated === null || graph !== ctx.graph) return false
    await resolvePageFonts(page.id, page.name, {})
    if (graph !== ctx.graph) return false
    graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, page.id))
    return true
  }

  /**
   * Loads a page's layers with their fonts and layout, ready to render, without switching to
   * it or superseding a page switch in progress. False when the document was closed or
   * replaced first. The page on screen already was prepared, when it was shown.
   */
  function preparePageNodes(pageId: string): Promise<boolean> {
    const graph = ctx.graph
    const page = graph.getNode(pageId)
    if (page?.type !== 'CANVAS') return Promise.resolve(false)
    if (pageId === ctx.state.currentPageId) return Promise.resolve(true)
    let preparations = offscreenPreparations.get(graph)
    if (!preparations) {
      preparations = new Map()
      offscreenPreparations.set(graph, preparations)
    }
    const pending = preparations.get(pageId)
    if (pending) return pending
    // A failed or superseded preparation is retried by the next caller.
    const forget = () => preparations.delete(pageId)
    const preparation = prepareOffscreenPage(graph, page).then(
      (ready) => {
        if (!ready) forget()
        return ready
      },
      (error: unknown) => {
        forget()
        throw error
      }
    )
    preparations.set(pageId, preparation)
    return preparation
  }

  async function switchPage(pageId: string, options: SwitchPageOptions = {}): Promise<void> {
    const prepared = await preparePage(pageId, options)
    if (prepared) commitPageSwitch(prepared)
  }

  function clearPageViewports() {
    populationWorkerGeneration++
    pageSwitchGeneration++
    populationWorkerInstance?.terminate()
    populationWorkerInstance = undefined
    pageViewportStore.clearPageViewports()
  }

  /** Puts a page back from its snapshot at its place among the pages. */
  function restorePage(pageId: string, index: number, subtree: Map<string, SceneNode>) {
    const page = subtree.get(pageId)
    if (!page) return
    restoreSubtree(ctx.graph, page, ctx.graph.rootId, subtree)
    ctx.graph.reorderChild(pageId, ctx.graph.rootId, index)
  }

  /** Removes a page, showing the one that takes its place when it was shown. */
  function removePage(pageId: string) {
    const index = ctx.graph.getPages().findIndex((page) => page.id === pageId)
    if (index === -1) return
    ctx.graph.deleteNode(pageId)
    pageViewportStore.deletePageViewport(pageId)
    if (ctx.state.currentPageId === pageId) {
      const remaining = ctx.graph.getPages()
      void switchPage(remaining[Math.min(index, remaining.length - 1)].id)
    }
  }

  function addPage(name?: string) {
    const pages = ctx.graph.getPages()
    const pageName = name ?? `Page ${pages.length + 1}`
    const previousPageId = ctx.state.currentPageId
    const page = ctx.graph.addPage(pageName)
    setDefaultPageBackground(ctx.graph, page, ctx.state.theme)
    const index = ctx.graph.getPages().findIndex((candidate) => candidate.id === page.id)
    return showNewPage('Add page', page.id, index, previousPageId)
  }

  /** Shows a page just made at `index`, as one undo step that takes it away again. */
  function showNewPage(
    label: string,
    pageId: string,
    index: number,
    previousPageId: string
  ): string {
    const subtree = snapshotSubtree(ctx.graph, pageId)
    ctx.undo.push({
      label,
      forward: () => {
        restorePage(pageId, index, subtree)
        void switchPage(pageId)
      },
      inverse: () => {
        if (ctx.state.currentPageId === pageId && ctx.graph.getNode(previousPageId))
          void switchPage(previousPageId)
        removePage(pageId)
      }
    })
    void switchPage(pageId)
    return pageId
  }

  /**
   * Figma's Duplicate page: a copy of the page, its background and its layers, named after it and
   * placed right after it, then shown. One undo step.
   */
  function duplicatePage(pageId: string): string | null {
    const source = ctx.graph.getNode(pageId)
    if (source?.type !== 'CANVAS') return null
    const previousPageId = ctx.state.currentPageId
    const page = ctx.graph.addPage(`${source.name} copy`)
    setPageBackgrounds(ctx.graph, page, [...getPageBackgrounds(source)])
    for (const child of ctx.graph.getChildren(pageId)) ctx.graph.cloneTree(child.id, page.id)
    const root = ctx.graph.getChildren(ctx.graph.rootId)
    ctx.graph.reorderChild(page.id, ctx.graph.rootId, root.findIndex(({ id }) => id === pageId) + 1)
    const index = ctx.graph.getChildren(ctx.graph.rootId).findIndex(({ id }) => id === page.id)
    return showNewPage('Duplicate page', page.id, index, previousPageId)
  }

  /** Deletes a page and its layers as one undo step, which brings both back where they were. */
  function deletePage(pageId: string) {
    const pages = ctx.graph.getPages()
    if (pages.length <= 1) return
    const index = pages.findIndex((page) => page.id === pageId)
    if (index === -1) return
    const subtree = snapshotSubtree(ctx.graph, pageId)
    const wasShown = ctx.state.currentPageId === pageId
    removePage(pageId)
    ctx.undo.push({
      label: 'Delete page',
      forward: () => removePage(pageId),
      inverse: () => {
        restorePage(pageId, index, subtree)
        if (wasShown) void switchPage(pageId)
      }
    })
  }

  function movePage(pageId: string, index: number) {
    const pages = ctx.graph.getPages()
    const currentIndex = pages.findIndex((page) => page.id === pageId)
    if (currentIndex === -1) return

    const nextIndex = Math.max(0, Math.min(index, pages.length - 1))
    if (nextIndex === currentIndex) return

    ctx.graph.insertChildAt(pageId, ctx.graph.rootId, nextIndex)
    ctx.undo.push({
      label: 'Move page',
      forward: () => ctx.graph.insertChildAt(pageId, ctx.graph.rootId, nextIndex),
      inverse: () => ctx.graph.insertChildAt(pageId, ctx.graph.rootId, currentIndex)
    })
  }

  function renamePage(pageId: string, name: string) {
    const previous = ctx.graph.getNode(pageId)?.name
    if (previous === undefined || previous === name) return
    ctx.graph.updateNode(pageId, { name })
    ctx.undo.push({
      label: 'Rename page',
      forward: () => ctx.graph.updateNode(pageId, { name }),
      inverse: () => ctx.graph.updateNode(pageId, { name: previous })
    })
  }

  function setPageColor(color: Color) {
    const page = ctx.graph.getNode(ctx.state.currentPageId)
    if (!page) return
    setPageBackgrounds(ctx.graph, page, [
      {
        type: 'SOLID',
        color: { ...color },
        opacity: 1,
        visible: true,
        blendMode: 'NORMAL'
      }
    ])
    syncPageColor()
    ctx.requestRender()
  }

  /** Fonts and, where the canvas does not lay layers out itself, layout for new top-level layers. */
  async function prepareAddedLayers(graph: SceneGraph, pageId: string, ids: string[]) {
    const page = graph.getNode(pageId)
    if (!page || ids.length === 0) return
    await resolvePageFonts(pageId, page.name, {}, ids)
    if (graph !== ctx.graph || presentsPages(graph)) return
    if (ctx.getRenderer() || getLayoutEngine())
      graph.applyDerivedLayoutDuring(() => {
        for (const id of ids) computeAllLayouts(graph, id)
      })
  }

  /**
   * Adds the rest of a page shown before all its layers loaded, a few artboards at a time, each
   * with its fonts and layout, so the canvas fills in while the person already works. Without
   * the worker, or once an edit retired it, the rest loads on the main thread in one go.
   */
  async function streamPageLayers(pageId: string, signal?: AbortSignal): Promise<void> {
    const graph = ctx.graph
    while (graph === ctx.graph && isReaderPagePending(graph, pageId)) {
      throwIfAborted(signal)
      const before = new Set(graph.getChildren(pageId).map((node) => node.id))
      const worker = populationWorker()
      const step = worker ? await worker.populateStep(pageId, signal) : null
      if (graph !== ctx.graph) return
      if (!step) await populatePage(pageId, null, signal)
      if (graph !== ctx.graph) return
      const added = graph
        .getChildren(pageId)
        .filter((node) => !before.has(node.id))
        .map((node) => node.id)
      await prepareAddedLayers(graph, pageId, added)
      ctx.requestRender()
      if (!step || step.complete) return
    }
  }

  /** Advances whenever a page switch starts, so a caller can tell it was overtaken. */
  function pageSwitchCount(): number {
    return pageSwitchGeneration
  }

  return {
    loadPageNodes,
    preparePageNodes,
    streamPageLayers,
    pageSwitchCount,
    preparePage,
    commitPageSwitch,
    switchPage,
    addPage,
    duplicatePage,
    deletePage,
    movePage,
    renamePage,
    setPageColor,
    clearPageViewports
  }
}
