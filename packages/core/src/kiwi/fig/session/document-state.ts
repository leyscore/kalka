import { createFigDocumentSession, type FigSessionCheckpoint } from '@kalka/fig'
import type { SceneGraph } from '@kalka/scene-graph'

import { readerSessionOptions, type FigReaderDiagnostic } from '#core/kiwi/fig/session/options'

type FigDocumentSession = ReturnType<typeof createFigDocumentSession>

/** Whether every page of the file is loaded, those Figma keeps to itself included. */
const hasLoadedAll = ({ pages, loadedPageIds }: FigDocumentSession) =>
  pages.every(({ id }) => loadedPageIds.has(id))

/**
 * Loads pages on this thread. The file is only opened here for the first of them when a worker
 * read the document, from where that worker got to.
 */
interface PageSource {
  bytes: ArrayBuffer
  session?: FigDocumentSession
}

/** What is left to read of the file a document was opened from. */
class DocumentReading {
  /** Where pages still come from; none once they are all loaded. */
  #source: PageSource | undefined
  /** How far a worker got, or this thread before it let go of the file. */
  #reached: FigSessionCheckpoint | undefined

  constructor(
    readonly graph: SceneGraph,
    source: PageSource,
    readonly skipped: FigReaderDiagnostic[],
    reached?: FigSessionCheckpoint
  ) {
    this.#source = source
    this.#reached = reached
  }

  /** Which records became which layers, and which pages are loaded. */
  get checkpoint(): FigSessionCheckpoint | undefined {
    return this.#source?.session?.checkpoint() ?? this.#reached
  }

  /** A worker loaded a page into the document. */
  advance(checkpoint: FigSessionCheckpoint): void {
    if (this.#source && !this.#source.session) this.#reached = checkpoint
  }

  isPending(pageId: string): boolean {
    if (!this.#source) return false
    const { session } = this.#source
    const { checkpoint } = this
    const source = checkpoint?.sources.find(([, graphId]) => graphId === pageId)
    if (!checkpoint || !source) return false
    const [sourceId] = source
    if (!session) return !checkpoint.loadedPageIds.includes(sourceId)
    return session.pages.some(({ id }) => id === sourceId) && !session.loadedPageIds.has(sourceId)
  }

  /** Loads what a page still lacks; false when that was nothing. */
  load(pageId: string): boolean {
    const source = this.#source
    if (!source) return false
    const session = (source.session ??= this.#open(source.bytes, this.graph))
    const page = session.pages.find(({ id }) => session.graphPageId(id) === pageId)
    if (!page) throw new Error(`Unknown graph page ${pageId}`)
    const isNew = !session.loadedPageIds.has(page.id)
    this.#loadInto(session, [page.id])
    return isNew
  }

  /**
   * Loads the pages no one is shown, such as the one where Figma keeps styles, so that saving
   * need not read them into a copy of the document each time. Left alone while a worker loads
   * pages, as two readers must not fill one document.
   */
  loadHidden(): boolean {
    const session = this.#source?.session
    if (!session) return false
    const hidden = session.pages.filter(
      ({ id, internalOnly }) => internalOnly && !session.loadedPageIds.has(id)
    )
    this.#loadInto(
      session,
      hidden.map(({ id }) => id)
    )
    return hidden.length > 0
  }

  /** Whether the file holds a page that the document lacks, as far as this thread can tell. */
  get isPartial(): boolean {
    if (!this.#source) return false
    const { session } = this.#source
    return !session || !hasLoadedAll(session)
  }

  /** Completes a copy of the document, and leaves the document itself as it is. */
  completeCopy(copy: SceneGraph): boolean {
    if (!this.#source || !this.isPartial) return false
    const session = this.#open(this.#source.bytes, copy)
    for (const { id } of session.pages) session.loadPage(id)
    return true
  }

  #open(bytes: ArrayBuffer, graph: SceneGraph): FigDocumentSession {
    const { checkpoint } = this
    if (!checkpoint) throw new Error('Missing reader checkpoint')
    return createFigDocumentSession(bytes, readerSessionOptions(this.skipped), {
      graph,
      checkpoint
    })
  }

  #loadInto(session: FigDocumentSession, pageIds: readonly string[]): void {
    // What the file holds is no edit.
    for (const id of pageIds) this.graph.applyImportedStateDuring(() => session.loadPage(id))
    if (!hasLoadedAll(session)) return
    // The session holds every record decoded, gigabytes for a large kit. Saving only what changed
    // still needs to know which record each layer came from.
    this.#reached = session.checkpoint()
    this.#source = undefined
  }
}

const readings = new WeakMap<SceneGraph, DocumentReading>()

/** A worker read the document this far, and loads its other pages for as long as it can. */
export function registerReaderRecovery(
  graph: SceneGraph,
  bytes: ArrayBuffer,
  checkpoint: FigSessionCheckpoint
): void {
  readings.set(graph, new DocumentReading(graph, { bytes }, [], checkpoint))
}

/** This thread read the document, with a session that can load its other pages. */
export function registerReaderSession(
  bytes: ArrayBuffer,
  session: FigDocumentSession,
  skipped: FigReaderDiagnostic[] = []
): void {
  const { graph } = session
  readings.set(graph, new DocumentReading(graph, { bytes, session }, skipped))
}

export function updateReaderRecovery(graph: SceneGraph, checkpoint: FigSessionCheckpoint): void {
  readings.get(graph)?.advance(checkpoint)
}

export function releaseReaderRecovery(graph: SceneGraph): void {
  readings.delete(graph)
}

export const hasReaderSession = (graph: SceneGraph): boolean => readings.has(graph)

export const readerCheckpoint = (graph: SceneGraph): FigSessionCheckpoint | undefined =>
  readings.get(graph)?.checkpoint

/** The records of the document's file that could not be used, those met while saving included. */
export const readerDiagnostics = (graph: SceneGraph): readonly FigReaderDiagnostic[] =>
  readings.get(graph)?.skipped ?? []

/** Whether the file holds more of a page than the document does. */
export const isReaderPagePending = (graph: SceneGraph, pageId: string): boolean =>
  readings.get(graph)?.isPending(pageId) ?? false

/** Loads a page of a document that was opened from a file, on this thread. */
export function recoverReaderPage(graph: SceneGraph, pageId: string): boolean {
  const reading = readings.get(graph)
  if (!reading) throw new Error('No reader recovery state')
  return reading.load(pageId)
}

/** Loads a page if any of it is left to load, and tells whether there was. */
export const populateFigPage = (graph: SceneGraph, pageId: string): boolean =>
  isReaderPagePending(graph, pageId) && recoverReaderPage(graph, pageId)

export const populateAllFigPages = (graph: SceneGraph): boolean =>
  graph
    .getPages()
    .map(({ id }) => populateFigPage(graph, id))
    .includes(true)

export const populateFigInternalPages = (graph: SceneGraph): boolean =>
  readings.get(graph)?.loadHidden() ?? false

export const hasPendingReaderPages = (graph: SceneGraph): boolean =>
  readings.get(graph)?.isPartial ?? false

/** Loads into `copy`, a copy of `graph`, the pages that `graph` lacks. */
export const populateReaderExport = (graph: SceneGraph, copy: SceneGraph): boolean =>
  readings.get(graph)?.completeCopy(copy) ?? false
