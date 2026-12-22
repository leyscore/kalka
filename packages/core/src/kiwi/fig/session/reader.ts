import { createFigDocumentSession } from '@kalka/fig'
import type { FigPageManifestEntry } from '@kalka/kiwi/fig'
import type { PackedLayers } from '@kalka/scene-graph'

import {
  buildFigPopulationDelta,
  installFigMutationJournal,
  type FigMutationJournal
} from '#core/kiwi/fig/population/delta'
import { readerSessionOptions, type FigReaderDiagnostic } from '#core/kiwi/fig/session/options'

/** Worker and main-thread transport for the .fig reader session for the FIG reader session. */
/**
 * About how many layers the first step of a page loaded a few artboards at a time adds: enough
 * to fill a screen at once, few enough that it shows up in a fraction of a second. Each later
 * step adds twice as many as the one before, so a large page arrives in a handful of steps and
 * the fixed cost of a step (its checkpoint, its message, the canvas) is paid only a few times.
 */
export const LAYER_STEP_NODES = 4000
const MAX_LAYER_STEP_NODES = 32_000

export function openReaderSession(
  bytes: ArrayBuffer,
  populate: 'all' | 'first-page' | 'first-layers' | 'none' = 'all'
) {
  const diagnostics: FigReaderDiagnostic[] = []
  const session = createFigDocumentSession(bytes, readerSessionOptions(diagnostics))
  const pages: FigPageManifestEntry[] = session.pages.map((page) => ({
    sourceId: page.id,
    name: page.name,
    position: page.position,
    internalOnly: page.internalOnly
  }))
  const sourceByGraph = new Map<string, string>()
  for (const page of session.pages) {
    const id = session.graphPageId(page.id)
    if (id) sourceByGraph.set(id, page.id)
  }
  /** How many layers the next step of each page may add. */
  const stepBudgets = new Map<string, number>()
  /**
   * Loads the next top-level layers of a page, in saved order, until they add about the page's
   * step budget or the page is whole. A page with no layers left loads whole, which also creates
   * a page that has none.
   */
  function loadLayerStep(
    sourceId: string,
    onProgress?: () => void,
    /** Where layers that can be read packed go, rather than into the session's graph. */
    packed?: PackedLayers[]
  ): void {
    const budget = stepBudgets.get(sourceId) ?? LAYER_STEP_NODES
    stepBudgets.set(sourceId, Math.min(budget * 2, MAX_LAYER_STEP_NODES))
    const plain = packed && session.packLayers(sourceId, budget)
    if (plain?.packed) packed?.push(plain.packed)
    const pending = plain?.left ?? session.pendingLayerIds(sourceId)
    const start = session.graph.nodeCount - (plain?.packed?.ids.length ?? 0)
    let next = 0
    let take = 4
    // A few artboards at first, so a page of a few huge ones does not overshoot by much; then as
    // many as the layers per artboard seen so far say the rest of the budget holds, at most
    // twice as many as were loaded so far.
    while (next < pending.length && (next === 0 || session.graph.nodeCount - start < budget)) {
      session.loadLayers(sourceId, pending.slice(next, next + take), onProgress)
      next += take
      const added = session.graph.nodeCount - start
      const perLayer = Math.max(1, added / next)
      take = Math.min(next, Math.max(1, Math.ceil((budget - added) / perLayer)))
    }
    if (session.pendingLayerIds(sourceId).length === 0) session.loadPage(sourceId, onProgress)
  }
  /** Loads what is left of a page, the layers that can be read packed into `packed`. */
  function loadRest(sourceId: string, onProgress?: () => void, packed?: PackedLayers[]): void {
    const plain = packed && session.packLayers(sourceId)
    if (plain?.packed) packed?.push(plain.packed)
    session.loadPage(sourceId, onProgress)
  }
  const loadedGraphIds = () =>
    [...session.loadedPageIds].flatMap((id) => {
      const graphId = session.graphPageId(id)
      return graphId ? [graphId] : []
    })
  if (populate === 'all') {
    for (const page of pages) if (!page.internalOnly) session.loadPage(page.sourceId)
  } else if (populate === 'first-page') {
    const page = pages.find((page) => !page.internalOnly)
    if (page) session.loadPage(page.sourceId)
  } else if (populate === 'first-layers') {
    const page = pages.find((page) => !page.internalOnly)
    if (page) loadLayerStep(page.sourceId)
  }
  /**
   * A step loaded ahead of its request, while the main thread was busy with the one before: the
   * page it belongs to, the journal still recording it, and what went wrong if it failed.
   */
  let ahead:
    | { sourceId: string; journal: FigMutationJournal; packed?: PackedLayers[]; error?: Error }
    | undefined
  return {
    session,
    /** Records skipped so far, including those of pages loaded later. */
    diagnostics,
    checkpoint: () => session.checkpoint(),
    graph: session.graph,
    pages,
    /** Every page a person can open is loaded, so the session has nothing left to load. */
    complete: () =>
      pages.every((page) => page.internalOnly || session.loadedPageIds.has(page.sourceId)),
    /**
     * Loads the next step of a page before it is asked for, so the worker reads it while the
     * main thread lays out and draws the step before. The next `populate` of any page sends it
     * along with what that call loads; a step of the same page is then already done.
     */
    prepareNextStep(pageId: string, packs = false) {
      const sourceId = sourceByGraph.get(pageId)
      if (!sourceId || ahead || session.loadedPageIds.has(sourceId)) return
      const journal = installFigMutationJournal(session.graph)
      const packed = packs ? [] : undefined
      ahead = { sourceId, journal, packed }
      try {
        loadLayerStep(sourceId, undefined, packed)
      } catch (error) {
        ahead.error = error instanceof Error ? error : new Error(String(error))
      }
    },
    /**
     * Loads the rest of a page, or with `step` only its next few artboards. `onProgress` is
     * called as the load advances, as `loadPage` calls it. With `packs` the delta suits a graph
     * that packs its nodes.
     */
    populate(pageId: string, onProgress?: () => void, step = false, packs = false) {
      const sourceId = sourceByGraph.get(pageId)
      if (!sourceId) throw new Error(`Unknown graph page ${pageId}`)
      const prepared = ahead
      ahead = undefined
      const readyStep = step && prepared?.sourceId === sourceId
      const populated = prepared?.sourceId === sourceId || !session.loadedPageIds.has(sourceId)
      const journal = prepared?.journal ?? installFigMutationJournal(session.graph)
      const packed = prepared?.packed ?? (packs ? [] : undefined)
      try {
        if (prepared?.error) throw prepared.error
        if (!step) loadRest(sourceId, onProgress, packed)
        else if (!readyStep) loadLayerStep(sourceId, onProgress, packed)
        onProgress?.()
        return {
          checkpoint: session.checkpoint(),
          populated,
          pageComplete: session.loadedPageIds.has(sourceId),
          delta: buildFigPopulationDelta(session.graph, journal, loadedGraphIds(), packed)
        }
      } finally {
        journal.stop()
      }
    }
  }
}
