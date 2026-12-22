import { createFigDocumentSession } from '@kalka/fig'
import type { FigPageManifestEntry } from '@kalka/kiwi/fig'
import type { PackedLayers } from '@kalka/scene-graph'

import type { ParseFigFileOptions } from '#core/io/formats/fig/read'
import { recordPopulation } from '#core/kiwi/fig/population/delta'
import {
  CONVERSION_GROUP_LAYERS,
  startPageConversion,
  type PageConversion
} from '#core/kiwi/fig/session/conversion/page'
import { readerSessionOptions, type FigReaderDiagnostic } from '#core/kiwi/fig/session/options'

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
  /** How much to load at once. */
  populate: NonNullable<ParseFigFileOptions['populate']> = 'all',
  /** How many other workers may convert layers for a graph that packs them. */
  conversionWorkers = 0
) {
  const diagnostics: FigReaderDiagnostic[] = []
  const session = createFigDocumentSession(bytes, readerSessionOptions(diagnostics))
  const pages = session.pages.map(({ id, name, position, internalOnly }): FigPageManifestEntry => ({
    sourceId: id,
    name,
    position,
    internalOnly
  }))
  /** The pages a person can open, the first of which a document opens at. */
  const shown = pages.filter(({ internalOnly }) => !internalOnly)
  const first = shown.at(0)?.sourceId
  /** The page of the file that is this one in the document. */
  const sourceOf = (pageId: string) =>
    session.pages.find(({ id }) => session.graphPageId(id) === pageId)?.id
  /** Pages whose plain layers other workers convert. */
  const conversions = new Map<string, PageConversion>()
  /** Pages asked about, whether or not other workers convert them. */
  const tried = new Set<string>()
  /** Has other workers convert the layers of a page that they can, when that is faster. */
  function startConversion(sourceId: string): void {
    if (conversionWorkers < 1 || tried.has(sourceId) || session.loadedPageIds.has(sourceId)) return
    tried.add(sourceId)
    const found = session.findPlainLayers(sourceId, CONVERSION_GROUP_LAYERS)
    const conversion = found && startPageConversion(found, conversionWorkers)
    if (conversion) conversions.set(sourceId, conversion)
  }
  /** Adds up to about `limit` layers other workers converted to `packed`; how many it added. */
  function addConverted(sourceId: string, packed: PackedLayers[], limit: number): number {
    let count = 0
    for (const { group, layers } of conversions.get(sourceId)?.take(limit) ?? []) {
      const added = session.addPacked(sourceId, group, layers)
      if (!added) continue
      packed.push(added)
      count += added.ids.length
    }
    return count
  }
  const loadPageIfWhole = (sourceId: string, onProgress?: () => void): void => {
    if (session.pendingLayerIds(sourceId).length === 0) session.loadPage(sourceId, onProgress)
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
    const most = stepBudgets.get(sourceId) ?? LAYER_STEP_NODES
    stepBudgets.set(sourceId, Math.min(most * 2, MAX_LAYER_STEP_NODES))
    const budget = most - (packed ? addConverted(sourceId, packed, most) : 0)
    if (budget > 0) loadPendingLayers(sourceId, budget, onProgress, packed)
    loadPageIfWhole(sourceId, onProgress)
  }
  /** Loads about `budget` of a page's layers here, but for those other workers convert. */
  function loadPendingLayers(
    sourceId: string,
    budget: number,
    onProgress?: () => void,
    packed?: PackedLayers[]
  ): void {
    const waiting = conversions.get(sourceId)?.waiting
    const plain = packed && session.packLayers(sourceId, budget, waiting)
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
  }
  /** Loads what is left of a page, the layers that can be read packed into `packed`. */
  function loadRest(sourceId: string, onProgress?: () => void, packed?: PackedLayers[]): void {
    if (packed) addConverted(sourceId, packed, Infinity)
    const plain = packed && session.packLayers(sourceId)
    if (plain?.packed) packed?.push(plain.packed)
    session.loadPage(sourceId, onProgress)
  }
  if (populate === 'all') for (const { sourceId } of shown) session.loadPage(sourceId)
  else if (first && populate === 'first-page') session.loadPage(first)
  else if (first && populate === 'first-layers') loadLayerStep(first)
  /**
   * A step loaded ahead of its request, while the main thread was busy with the one before: the
   * page it belongs to, the journal still recording it, and what went wrong if it failed.
   */
  let ahead:
    | {
        sourceId: string
        journal: ReturnType<typeof recordPopulation>
        packed?: PackedLayers[]
        error?: Error
      }
    | undefined
  return {
    session,
    /** Records skipped so far, including those of pages loaded later. */
    diagnostics,
    checkpoint: () => session.checkpoint(),
    graph: session.graph,
    pages,
    /** Every page a person can open is loaded, so the session has nothing left to load. */
    complete: () => shown.every(({ sourceId }) => session.loadedPageIds.has(sourceId)),
    /** Has other workers start on the page a document opens at, before it is asked for. */
    convertFirstPage() {
      if (first) startConversion(first)
    },
    /**
     * Waits until the layers of a page other workers convert are ready for `populate` to send
     * some, or with `whole` all of them.
     */
    async whenConverted(pageId: string, whole: boolean, onProgress?: () => void) {
      const sourceId = sourceOf(pageId)
      if (!sourceId) return
      startConversion(sourceId)
      const prepared = ahead?.sourceId === sourceId && (ahead.packed?.length ?? 0) > 0
      if (whole || !prepared) await conversions.get(sourceId)?.ready(whole, onProgress)
    },
    /** Stops the workers that convert layers. */
    dispose() {
      for (const conversion of conversions.values()) conversion.dispose()
    },
    /**
     * Loads the next step of a page before it is asked for, so the worker reads it while the
     * main thread lays out and draws the step before. The next `populate` of any page sends it
     * along with what that call loads; a step of the same page is then already done.
     */
    prepareNextStep(pageId: string, packs = false) {
      const sourceId = sourceOf(pageId)
      if (!sourceId || ahead || session.loadedPageIds.has(sourceId)) return
      const journal = recordPopulation(session.graph)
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
      const sourceId = sourceOf(pageId)
      if (!sourceId) throw new Error(`Unknown graph page ${pageId}`)
      const prepared = ahead
      ahead = undefined
      const readyStep = step && prepared?.sourceId === sourceId
      const populated = prepared?.sourceId === sourceId || !session.loadedPageIds.has(sourceId)
      const journal = prepared?.journal ?? recordPopulation(session.graph)
      const packed = prepared?.packed ?? (packs ? [] : undefined)
      try {
        if (prepared?.error) throw prepared.error
        if (!step) loadRest(sourceId, onProgress, packed)
        else if (!readyStep) loadLayerStep(sourceId, onProgress, packed)
        else if (packed && addConverted(sourceId, packed, MAX_LAYER_STEP_NODES) > 0)
          loadPageIfWhole(sourceId, onProgress)
        onProgress?.()
        return {
          checkpoint: session.checkpoint(),
          populated,
          pageComplete: session.loadedPageIds.has(sourceId),
          delta: journal.delta(packed)
        }
      } finally {
        journal.stop()
      }
    }
  }
}
