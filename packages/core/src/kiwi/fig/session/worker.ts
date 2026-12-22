import {
  SERIALIZED_NODE_CHUNK,
  serializeSceneGraph,
  type SerializedSceneGraph
} from '#core/kiwi/fig/parse/transfer'
import { figPopulationDeltaTransferList } from '#core/kiwi/fig/population/delta'
import { createFigArchiveOperations } from '#core/kiwi/fig/session/archive'
import type {
  FigSessionOpenRequest,
  FigSessionRequest,
  FigSessionResponse
} from '#core/kiwi/fig/session/protocol'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

let session: ReturnType<typeof openReaderSession> | undefined
let archive: ReturnType<typeof createFigArchiveOperations> | undefined
let port: MessagePort | undefined

/** How often a page load reports that it is still advancing. */
const PROGRESS_INTERVAL_MS = 1000

function respond(message: FigSessionResponse, transfer: Transferable[] = []): void {
  port?.postMessage(message, transfer)
}

/** What the page loads asked for so far do, one after the other. */
let loads = Promise.resolve()

function queueLoad(load: () => void | Promise<void>): Promise<void> {
  const loaded = loads.then(load)
  loads = loaded.catch(() => undefined)
  return loaded
}

/** Drops the reader, and the workers that convert layers for it. */
function dropSession(): void {
  session?.dispose()
  session = undefined
}

type PopulateRequest = Extract<FigSessionRequest, { type: 'populate' }>

async function populate(request: PopulateRequest): Promise<void> {
  const { requestId, pageId } = request
  const step = request.step === true
  const packs = request.packs === true
  let reportedAt = performance.now()
  const onProgress = () => {
    const now = performance.now()
    if (now - reportedAt < PROGRESS_INTERVAL_MS) return
    reportedAt = now
    respond({ type: 'population-progress', requestId })
  }
  if (packs) await session?.whenConverted(pageId, !step, onProgress)
  if (!session) throw new Error('FIG session has no retained reader')
  const result = session.populate(pageId, onProgress, step, packs)
  respond(
    {
      type: 'population-result',
      requestId,
      baseRevision: request.baseRevision,
      ...result
    },
    figPopulationDeltaTransferList(result.delta)
  )
  // With every page loaded the reader has nothing left to do; letting it go frees most of the
  // worker's memory. A later request for a hidden page falls back to the main thread.
  if (session.complete()) dropSession()
  else if (step && !result.pageComplete) {
    // Read the next step while the main thread shows this one; a request that comes meanwhile
    // waits for it, and takes it along.
    const pending = session
    setTimeout(() => {
      void queueLoad(() => {
        if (session === pending) pending.prepareNextStep(pageId, packs)
      })
    }, 0)
  }
}

type ArchiveRequest = Extract<
  FigSessionRequest,
  { type: 'original-archive' | 'archive-info' | 'component-pages' | 'patch-archive' }
>

function answerArchiveRequest(request: ArchiveRequest): void {
  const { requestId } = request
  try {
    if (!archive) throw new Error('FIG session has no original archive')
    if (request.type === 'original-archive') {
      const bytes = archive.original()
      port?.postMessage({ type: 'original-archive-result', requestId, bytes }, [bytes.buffer])
    } else if (request.type === 'archive-info') {
      respond({ type: 'archive-info-result', requestId, info: archive.info() })
    } else if (request.type === 'component-pages') {
      const pageIds = archive.componentPages(request.componentIds)
      respond({ type: 'component-pages-result', requestId, pageIds })
    } else {
      const bytes = archive.patch(request.patch, request.input)
      port?.postMessage({ type: 'patch-archive-result', requestId, bytes }, [bytes.buffer])
    }
  } catch (error) {
    respond({
      type: 'archive-error',
      requestId,
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

function handleRequest(request: FigSessionRequest): void {
  if (
    request.type === 'original-archive' ||
    request.type === 'archive-info' ||
    request.type === 'component-pages' ||
    request.type === 'patch-archive'
  ) {
    answerArchiveRequest(request)
    return
  }
  if (request.type === 'dispose') {
    dropSession()
    archive = undefined
    respond({ type: 'disposed' })
    port?.close()
    port = undefined
    self.close()
    return
  }
  if (request.type === 'cancel') return
  if (request.type === 'retire') {
    dropSession()
    return
  }
  queueLoad(() => populate(request)).catch((error: unknown) => {
    respond({
      type: 'population-error',
      requestId: request.requestId,
      error: error instanceof Error ? error.message : String(error)
    })
  })
}

type GraphMessage = Extract<FigSessionResponse, { type: 'graph' }>

/** The wait between two parts of the layers, which lets the receiving thread draw a frame. */
const NODE_PART_GAP_MS = 8

/**
 * Sends the graph with its layers ahead of it, in parts. One message with all of them took the
 * receiving thread most of a second to read on a large document, with the app frozen meanwhile.
 */
async function sendGraph(
  serialized: SerializedSceneGraph,
  checkpoint: GraphMessage['checkpoint'],
  archiveInfo: GraphMessage['archiveInfo']
): Promise<void> {
  for (let start = 0; start < serialized.nodes.length; start += SERIALIZED_NODE_CHUNK) {
    respond({
      type: 'graph-nodes',
      nodes: serialized.nodes.slice(start, start + SERIALIZED_NODE_CHUNK)
    })
    await new Promise<void>((resolve) => {
      setTimeout(resolve, NODE_PART_GAP_MS)
    })
  }
  respond({ type: 'graph', graph: { ...serialized, nodes: [] }, checkpoint, archiveInfo })
}

/** Sends the document, then starts on the rest of its first page. */
async function open(
  opened: ReturnType<typeof openReaderSession>,
  archiveInfo: GraphMessage['archiveInfo']
): Promise<void> {
  try {
    await sendGraph(serializeSceneGraph(opened.graph), opened.checkpoint(), archiveInfo)
  } catch (error) {
    respond({ type: 'graph', error: error instanceof Error ? error.message : String(error) })
    return
  }
  await queueLoad(() => session?.convertFirstPage())
}

self.onmessage = (event: MessageEvent<FigSessionOpenRequest>) => {
  const request = event.data
  port = request.port
  port.onmessage = (message: MessageEvent<FigSessionRequest>) => handleRequest(message.data)
  port.start()
  // The worker copies the archive itself, so the main thread sends the file once.
  const archiveBytes = request.buffer.slice(0)
  try {
    const { populate, conversionWorkers } = request.options ?? {}
    const opened = openReaderSession(request.buffer, populate, conversionWorkers)
    const archiveInfo = opened.session.archiveRecordInfo()
    archive = createFigArchiveOperations(archiveBytes, () => archiveInfo)
    respond({ type: 'page-manifest', pages: opened.pages })
    const lazy = populate !== undefined && populate !== 'all'
    // A document already whole, such as one with a single page, keeps no reader.
    session = lazy && !opened.complete() ? opened : undefined
    void open(opened, archiveInfo)
  } catch (error) {
    respond({ type: 'graph', error: error instanceof Error ? error.message : String(error) })
  }
}
