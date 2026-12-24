import type { FigArchiveRecordInfo } from '@kalka/fig'

import { SERIALIZED_NODE_CHUNK, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import { figPopulationDeltaTransferList } from '#core/kiwi/fig/population/delta'
import { answerFigArchive, openFigArchive, type FigArchive } from '#core/kiwi/fig/session/archive'
import type {
  FigSessionOpenRequest,
  FigSessionPopulateRequest,
  FigSessionRequest,
  FigSessionResponse
} from '#core/kiwi/fig/session/protocol'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

type Reader = ReturnType<typeof openReaderSession>

/** How often a load that goes on says so. */
const PROGRESS_INTERVAL_MS = 1000

/** Between two parts of the layers, for the app to draw a frame. */
const PART_GAP_MS = 8

/** Layers moved between two answers to the app. */
const PACKED_AT_ONCE = 2000

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Calls `say` when called, but not within `interval` ms of the last time, or of the start. */
function every(interval: number, say: () => void): () => void {
  let last = performance.now()
  return () => {
    const now = performance.now()
    if (now - last < interval) return
    last = now
    say()
  }
}

/** Reads one file for a document of the app, and holds it until the document closes. */
class FigFileServer {
  readonly #port: MessagePort
  /** Loads the pages that are left, for as long as there are any and the app wants them. */
  #reader: Reader | undefined
  #archive: FigArchive | undefined
  /** The last of the loads asked for, which go one after the other. */
  #lastLoad: Promise<unknown> = Promise.resolve()

  constructor(port: MessagePort) {
    this.#port = port
    port.onmessage = ({ data }: MessageEvent<FigSessionRequest>) => this.#handle(data)
    port.start()
  }

  #say(message: FigSessionResponse, transfer: Transferable[] = []): void {
    this.#port.postMessage(message, transfer)
  }

  async open(buffer: ArrayBuffer, options: FigSessionOpenRequest['options'] = {}): Promise<void> {
    const { populate = 'all', conversionWorkers } = options
    try {
      // The reader uses up what it is given, and the app sends the file only once.
      const kept = buffer.slice(0)
      const reader = openReaderSession(buffer, populate, conversionWorkers)
      const archiveInfo = reader.session.archiveRecordInfo()
      this.#archive = openFigArchive(kept, archiveInfo)
      this.#say({ type: 'page-manifest', pages: reader.pages })
      if (populate !== 'all' && !reader.complete()) this.#reader = reader
      await this.#send(reader, archiveInfo)
    } catch (error) {
      this.#say({ type: 'graph', error: wordsOf(error) })
      return
    }
    await this.#inTurn(() => this.#reader?.convertFirstPage())
  }

  /**
   * Sends the document with its layers ahead of it, in parts: all of them in one message would
   * freeze the app for most of a second while it takes in a large document.
   */
  async #send({ graph, checkpoint }: Reader, archiveInfo: FigArchiveRecordInfo): Promise<void> {
    const { nodes, ...around } = serializeSceneGraph(graph)
    // Taken together with the layers: pages asked for meanwhile are sent after the document.
    const reached = checkpoint()
    for (let sent = 0; sent < nodes.length; sent += SERIALIZED_NODE_CHUNK) {
      this.#say({ type: 'graph-nodes', nodes: nodes.slice(sent, sent + SERIALIZED_NODE_CHUNK) })
      await wait(PART_GAP_MS)
    }
    this.#say({
      type: 'graph',
      graph: { ...around, nodes: [] },
      checkpoint: reached,
      archiveInfo
    })
  }

  #handle(request: FigSessionRequest): void {
    if (request.type === 'archive') return this.#answer(request)
    if (request.type === 'retire') return this.#dropReader()
    if (request.type === 'dispose') return this.#close()
    const { requestId } = request
    this.#inTurn(() => this.#load(request)).catch((error: unknown) => {
      this.#say({ type: 'population-error', requestId, error: wordsOf(error) })
    })
  }

  #answer({ requestId, question }: Extract<FigSessionRequest, { type: 'archive' }>): void {
    const type = 'archive-answer'
    try {
      if (!this.#archive) throw new Error('FIG session has no original archive')
      const answer = answerFigArchive(this.#archive, question)
      // Bytes made for the answer are handed over; the kept file is not among them.
      const bytes = answer instanceof Uint8Array ? [answer.buffer] : []
      this.#say({ type, requestId, answer }, bytes)
    } catch (error) {
      this.#say({ type, requestId, error: wordsOf(error) })
    }
  }

  #inTurn(load: () => void | Promise<void>): Promise<void> {
    const loading = this.#lastLoad.then(load)
    this.#lastLoad = loading.catch(() => undefined)
    return loading
  }

  async #load(request: FigSessionPopulateRequest): Promise<void> {
    const { requestId, pageId, step = false, packs = false } = request
    const progress = every(PROGRESS_INTERVAL_MS, () =>
      this.#say({ type: 'population-progress', requestId })
    )
    if (packs) await this.#reader?.whenConverted(pageId, !step, progress)
    const reader = this.#reader
    if (!reader) throw new Error('FIG session has no retained reader')
    const loaded = reader.populate(pageId, progress, step, packs)
    this.#say(
      { type: 'population-result', requestId, ...loaded },
      figPopulationDeltaTransferList(loaded.delta)
    )
    // Without pages left, the records it holds, most of this worker's memory, serve no one.
    if (reader.complete()) this.#dropReader()
    else if (step && !loaded.pageComplete) this.#readAhead(reader, pageId, packs)
    else void this.#packLayers(reader)
  }

  /**
   * Moves the layers of the pages sent out of the memory this worker shares with the app: they
   * stay only for the pages left, whose instances copy them.
   */
  async #packLayers({ graph }: Reader): Promise<void> {
    graph.enableNodePacking()
    // The first pass only sets apart the layers read since the last one.
    for (let pass = 0; pass < 2; pass++) while (graph.packIdleNodes(PACKED_AT_ONCE)) await wait(0)
  }

  /** Reads the next step while the app shows this one. A page asked for by then takes it along. */
  #readAhead(reader: Reader, pageId: string, packs: boolean): void {
    setTimeout(() => {
      void this.#inTurn(() => {
        if (this.#reader === reader) reader.prepareNextStep(pageId, packs)
      })
    }, 0)
  }

  #dropReader(): void {
    this.#reader?.dispose()
    this.#reader = undefined
  }

  #close(): void {
    this.#dropReader()
    this.#archive = undefined
    this.#say({ type: 'disposed' })
    this.#port.close()
    self.close()
  }
}

self.onmessage = ({ data }: MessageEvent<FigSessionOpenRequest>) => {
  void new FigFileServer(data.port).open(data.buffer, data.options)
}
