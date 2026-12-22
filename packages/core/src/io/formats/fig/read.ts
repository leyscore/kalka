import type { FigPageManifestEntry } from '@kalka/kiwi/fig'
import type { SceneGraph } from '@kalka/scene-graph'

import { IS_BROWSER } from '#core/constants/environment'
import { createNodeReader, deserializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import { registerFigPopulationWorker } from '#core/kiwi/fig/population/client'
import {
  localFigArchive,
  registerFigArchive,
  workerFigArchive,
  type FigArchiveAccess
} from '#core/kiwi/fig/session/archive'
import { createFigSessionWorker } from '#core/kiwi/fig/session/client'
import {
  registerReaderRecovery,
  registerReaderSession
} from '#core/kiwi/fig/session/document-state'
import { keepOriginalFigArchive } from '#core/kiwi/fig/session/original-archive'
import type { FigSessionOpenRequest, FigSessionResponse } from '#core/kiwi/fig/session/protocol'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

export interface ParseFigFileOptions {
  /** How much of the file to load now; the rest loads when it is asked for. All of it if absent. */
  populate?: 'all' | 'first-page' | 'first-layers' | 'none'
  /**
   * How many other workers may help convert the layers of a large page, for a graph that packs
   * its nodes. Each holds the whole file uncompressed.
   */
  conversionWorkers?: number
  /** Told the file's pages as soon as they are known, before their layers. */
  onPages?: (pages: readonly FigPageManifestEntry[]) => void
  signal?: AbortSignal
}

/** The file itself cannot be read, so reading it again some other way would fail too. */
class UnreadableFigError extends Error {
  override name = 'UnreadableFigError'
}

export async function readFigFile(
  file: File,
  options: ParseFigFileOptions = {}
): Promise<SceneGraph> {
  options.signal?.throwIfAborted()
  return parseFigFile(await file.arrayBuffer(), options)
}

/** Opens a `.fig`, in a worker where there are any, so that a large one does not freeze the page. */
export async function parseFigFile(
  buffer: ArrayBuffer,
  options: ParseFigFileOptions = {}
): Promise<SceneGraph> {
  options.signal?.throwIfAborted()
  if (!IS_BROWSER || typeof Worker === 'undefined') return parseOnThisThread(buffer, options)
  try {
    return await parseFigFileViaWorker(buffer, options)
  } catch (error) {
    if (options.signal?.aborted || error instanceof UnreadableFigError) throw error
    console.warn('Worker parsing failed, falling back to main thread:', error)
    return parseOnThisThread(buffer, options)
  }
}

function parseOnThisThread(buffer: ArrayBuffer, options: ParseFigFileOptions): SceneGraph {
  const { graph, session, pages, diagnostics } = openReaderSession(buffer, options.populate)
  options.onPages?.(pages)
  options.signal?.throwIfAborted()
  const bytes = buffer.slice(0)
  // The archive is needed for as long as the document, and the session only until it is loaded.
  const archive = localFigArchive(bytes, session.archiveRecordInfo())
  registerReaderSession(bytes, session, diagnostics)
  keepArchive(graph, archive)
  return graph
}

/** Remembers the file a document came from, which saving it writes back with only the edits. */
function keepArchive(graph: SceneGraph, archive: FigArchiveAccess): void {
  registerFigArchive(graph, archive)
  keepOriginalFigArchive(graph, () => archive.original())
}

type GraphResponse = Extract<FigSessionResponse, { type: 'graph' }>

/** A worker reading one file, and the channel it answers on. */
class FigReader {
  readonly worker = createFigSessionWorker()
  readonly port: MessagePort
  private readonly theirs: MessagePort

  constructor() {
    const { port1, port2 } = new MessageChannel()
    this.port = port1
    this.theirs = port2
  }

  /** Sends the file, and resolves with the document once its layers have all been received. */
  open(
    buffer: ArrayBuffer,
    { populate, conversionWorkers, onPages, signal }: ParseFigFileOptions,
    onLayers: (layers: Extract<FigSessionResponse, { type: 'graph-nodes' }>['nodes']) => void
  ): Promise<GraphResponse> {
    let abort: (() => void) | undefined
    const answered = new Promise<GraphResponse>((resolve, reject) => {
      abort = () => reject(new DOMException('Aborted', 'AbortError'))
      signal?.addEventListener('abort', abort)
      this.worker.onerror = ({ message }) =>
        reject(new Error(message || 'Worker failed to parse .fig file'))
      this.port.onmessage = ({ data }: MessageEvent<FigSessionResponse>) => {
        if (data.type === 'page-manifest') onPages?.(data.pages)
        else if (data.type === 'graph-nodes') onLayers(data.nodes)
        else if (data.type === 'graph') resolve(data)
      }
    })
    const request: FigSessionOpenRequest = {
      type: 'open',
      // A copy is handed over: the caller, and the main thread if this fails, keep the file.
      buffer: buffer.slice(0),
      options: { populate, conversionWorkers },
      port: this.theirs
    }
    this.worker.postMessage(request, [request.buffer, request.port])
    return answered.finally(() => {
      // The worker may live as long as the document; it must not hold on to this request.
      if (abort) signal?.removeEventListener('abort', abort)
      this.port.onmessage = null
      this.worker.onerror = null
    })
  }

  stop(): void {
    const { port } = this
    port.postMessage({ type: 'dispose' })
    port.close()
    this.worker.terminate()
  }
}

export async function parseFigFileViaWorker(
  buffer: ArrayBuffer,
  options: ParseFigFileOptions
): Promise<SceneGraph> {
  options.signal?.throwIfAborted()
  const reader = new FigReader()
  try {
    const layers = createNodeReader()
    const response = await reader.open(buffer, options, (nodes) => layers.read(nodes))
    if (response.error || !response.graph)
      throw new UnreadableFigError(response.error ?? 'Worker failed to parse .fig file')
    const graph = deserializeSceneGraph(response.graph, layers)
    if (options.populate && options.populate !== 'all')
      keepReading(graph, reader, buffer.slice(0), response)
    else reader.stop()
    return graph
  } catch (error) {
    reader.stop()
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/** Leaves the worker running, to load the pages it has not yet and to write the file back. */
function keepReading(
  graph: SceneGraph,
  { worker, port }: FigReader,
  bytes: ArrayBuffer,
  { checkpoint, archiveInfo }: GraphResponse
): void {
  if (!checkpoint || !archiveInfo) throw new Error('Missing reader checkpoint')
  registerReaderRecovery(graph, bytes, checkpoint)
  // Should the worker fail, this thread takes over with its own copy of the file.
  const archive = workerFigArchive(port, worker, () => localFigArchive(bytes, archiveInfo))
  registerFigPopulationWorker(graph, { worker, port, stop: () => archive.dropWorker() })
  keepArchive(graph, archive)
}
