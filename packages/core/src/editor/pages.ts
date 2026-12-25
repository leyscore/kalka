import { copyScreenArrows } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import {
  getPageBackgrounds,
  getPageColor,
  setDefaultPageBackground,
  setPageBackgrounds
} from '#core/figma-api/page-backgrounds'
import type { ViewportTransform } from '#core/geometry'

import { restoreSubtree, snapshotSubtree, type LayerCopies } from './history/subtree'
import { createPageLoading, type PreparedPage, type PreparePageOptions } from './pages/loading'
import type { EditorContext } from './types'

export type { PageSwitchProgress, PreparedPage, PreparePageOptions } from './pages/loading'

export type SwitchPageOptions = PreparePageOptions

/** Where a page opens until the person has moved around on it. */
const FIRST_VIEW: ViewportTransform = { panX: 0, panY: 0, zoom: 1 }

export function createPageActions(ctx: EditorContext) {
  const { reset: resetLoading, ...loading } = createPageLoading(ctx)
  /** Where each page was left, for when it is shown again. */
  const views = new Map<string, ViewportTransform>()

  function syncPageColor() {
    ctx.state.pageColor = getPageColor(ctx.graph.getNode(ctx.state.currentPageId))
  }
  syncPageColor()
  ctx.onEditorEvent('graph:replaced', syncPageColor)
  ctx.onEditorEvent('node:updated', (id, changes) => {
    if (id === ctx.state.currentPageId && changes.source) syncPageColor()
  })

  const pageIndex = (pageId: string) => ctx.graph.getPages().findIndex(({ id }) => id === pageId)

  /** The place among the document's children that puts a page at `index` of the pages listed. */
  function childIndex(pageId: string, index: number): number {
    const { graph } = ctx
    const others = graph.getChildren(graph.rootId).filter(({ id }) => id !== pageId)
    const listed = others.filter(({ internalOnly }) => !internalOnly)
    const next = listed.at(index)
    return next ? others.indexOf(next) : others.length
  }

  /** Shows a prepared page, unless another switch started since. */
  function commitPageSwitch({ pageId, generation }: PreparedPage): boolean {
    if (generation !== loading.pageSwitchCount()) return false
    if (ctx.graph.getNode(pageId)?.type !== 'CANVAS') return false

    const { state } = ctx
    const leftId = state.currentPageId
    views.set(leftId, { panX: state.panX, panY: state.panY, zoom: state.zoom })
    state.currentPageId = pageId
    state.enteredContainerId = null
    ctx.setSelectedIds(new Set())
    syncPageColor()
    Object.assign(state, views.get(pageId) ?? FIRST_VIEW)
    if (leftId !== pageId) ctx.emitEditorEvent('page:changed', pageId, leftId)
    ctx.requestRender()
    return true
  }

  async function switchPage(pageId: string, options: SwitchPageOptions = {}): Promise<void> {
    const prepared = await loading.preparePage(pageId, options)
    if (prepared) commitPageSwitch(prepared)
  }

  /** Forgets the pages of a document that was replaced. */
  function clearPageViewports() {
    resetLoading()
    views.clear()
  }

  /** Puts a page back from its snapshot at its place among the pages. */
  function restorePage(pageId: string, index: number, layers: LayerCopies) {
    const { graph } = ctx
    if (restoreSubtree(graph, layers, pageId, graph.rootId))
      graph.reorderChild(pageId, graph.rootId, childIndex(pageId, index))
  }

  /** Removes a page, showing the one that takes its place when it was shown. */
  function removePage(pageId: string) {
    const index = pageIndex(pageId)
    if (index === -1) return
    ctx.graph.deleteNode(pageId)
    views.delete(pageId)
    if (ctx.state.currentPageId !== pageId) return
    const others = ctx.graph.getPages()
    void switchPage(others[Math.min(index, others.length - 1)].id)
  }

  /** Shows a page just made at `index`, as one undo step that takes it away again. */
  function showNewPage(label: string, pageId: string, index: number): string {
    const { graph } = ctx
    const cameFrom = ctx.state.currentPageId
    const layers = snapshotSubtree(graph, pageId)
    ctx.undo.push({
      label,
      forward: () => {
        restorePage(pageId, index, layers)
        void switchPage(pageId)
      },
      inverse: () => {
        if (ctx.state.currentPageId === pageId && ctx.graph.getNode(cameFrom))
          void switchPage(cameFrom)
        removePage(pageId)
      }
    })
    void switchPage(pageId)
    return pageId
  }

  function addPage(name = `Page ${ctx.graph.getPages().length + 1}`): string {
    const page = ctx.graph.addPage(name)
    setDefaultPageBackground(ctx.graph, page, ctx.state.theme ?? 'light')
    return showNewPage('Add page', page.id, pageIndex(page.id))
  }

  /**
   * Figma's Duplicate page: a copy of the page, its background and its layers, named after it and
   * placed right after it, then shown. One undo step.
   */
  function duplicatePage(pageId: string): string | null {
    const { graph } = ctx
    const original = graph.getNode(pageId)
    if (original?.type !== 'CANVAS') return null
    const copy = graph.addPage(`${original.name} copy`)
    setPageBackgrounds(graph, copy, [...getPageBackgrounds(original)])
    for (const layer of graph.getChildren(pageId)) graph.cloneTree(layer.id, copy.id)
    copyScreenArrows(graph, pageId, copy.id)
    // Among all of the document's children, as pages kept out of sight count here.
    const place = (id: string) =>
      graph.getChildren(graph.rootId).findIndex((page) => page.id === id)
    graph.reorderChild(copy.id, graph.rootId, place(pageId) + 1)
    return showNewPage('Duplicate page', copy.id, pageIndex(copy.id))
  }

  /** Deletes a page and its layers as one undo step, which brings both back where they were. */
  function deletePage(pageId: string) {
    const index = pageIndex(pageId)
    if (index === -1 || ctx.graph.getPages().length === 1) return
    const layers = snapshotSubtree(ctx.graph, pageId)
    const wasShown = ctx.state.currentPageId === pageId
    removePage(pageId)
    ctx.undo.push({
      label: 'Delete page',
      forward: () => removePage(pageId),
      inverse: () => {
        restorePage(pageId, index, layers)
        if (wasShown) void switchPage(pageId)
      }
    })
  }

  function movePage(pageId: string, index: number) {
    const from = pageIndex(pageId)
    const to = Math.max(0, Math.min(index, ctx.graph.getPages().length - 1))
    if (from === -1 || from === to) return
    const moveTo = (place: number) =>
      ctx.graph.insertChildAt(pageId, ctx.graph.rootId, childIndex(pageId, place))
    ctx.undo.execute({
      label: 'Move page',
      forward: () => moveTo(to),
      inverse: () => moveTo(from)
    })
  }

  function renamePage(pageId: string, name: string) {
    const page = ctx.graph.getNode(pageId)
    if (!page || page.name === name) return
    const { name: before } = page
    ctx.undo.execute({
      label: 'Rename page',
      forward: () => ctx.graph.updateNode(pageId, { name }),
      inverse: () => ctx.graph.updateNode(pageId, { name: before })
    })
  }

  function setPageColor(color: Color) {
    const page = ctx.graph.getNode(ctx.state.currentPageId)
    if (!page) return
    const background = { type: 'SOLID', color: { ...color }, opacity: 1 } as const
    setPageBackgrounds(ctx.graph, page, [{ ...background, visible: true, blendMode: 'NORMAL' }])
    syncPageColor()
    ctx.requestRender()
  }

  return {
    ...loading,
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
