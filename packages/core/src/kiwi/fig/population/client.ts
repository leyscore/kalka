import type { SceneGraph } from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive'
import { releaseReaderRecovery, updateReaderRecovery } from '#core/kiwi/fig/session/document-state'
import { onLayerChange } from '#core/kiwi/fig/session/layer-events'
import { forgetOriginalFigArchive } from '#core/kiwi/fig/session/original-archive'
import type { FigPopulationAnswer, FigSessionResponse } from '#core/kiwi/fig/session/protocol'

import { applyFigPopulationDelta } from './delta'

/** Beyond this, taking what a worker loads costs the app more than loading pages itself. */
const MOST_LAYERS = 200_000

/**
 * How long a load may stay silent before the worker is taken for stuck. A large page takes longer
 * than this, but the worker says every second that it is still at it.
 */
const LONGEST_SILENCE_MS = 30_000

/** What asking for the next few artboards of a page did. */
export interface FigPopulationStep {
  /** Whether it added layers. */
  populated: boolean
  /** Whether the page now has them all. */
  complete: boolean
}

/** Loads pages through a worker. Once that is over it answers null, and pages load without it. */
export interface FigPopulationWorker {
  /** Loads all that is left of a page, and tells whether that was anything. */
  populate(pageId: string, signal?: AbortSignal): Promise<boolean | null>
  /** Loads the next few artboards of a page. */
  populateStep(pageId: string, signal?: AbortSignal): Promise<FigPopulationStep | null>
  /** Loads no more pages this way. The worker lives on for the file it holds. */
  terminate(): void
}

/** What tests and diagnosis can hear of, as `kalka:fig-population-worker` events. */
type FigPopulationWorkerTelemetry =
  | { event: 'registered' | 'terminated' }
  | { event: 'fallback'; reason: 'oversized' | 'worker-error' }
  | { event: 'stale'; reason: 'graph-mutation' }
  | {
      event: 'populate'
      durationMs: number
      applyMs: number
      created: number
      updated: number
      deleted: number
    }

function tell(detail: FigPopulationWorkerTelemetry): void {
  if (typeof globalThis.dispatchEvent !== 'function') return
  globalThis.dispatchEvent(new CustomEvent('kalka:fig-population-worker', { detail }))
}

/** The worker that read a document, and how to do without it. */
export interface FigPageReader {
  worker: Pick<Worker, 'onerror'>
  port: Pick<MessagePort, 'postMessage' | 'start' | 'onmessage'>
  /** Stops the worker, once whoever else needs it has what it takes to go on. */
  stop: () => void
}

/** Why no more pages are loaded through the worker. */
type Ending = 'closed' | 'edited' | 'refused' | 'broken' | 'given up'

/** A page that was asked for. */
interface PageLoad {
  askedAt: number
  /** The worker is still at it. */
  isAlive(): void
  end(step: FigPopulationStep | null): void
}

const workers = new WeakMap<SceneGraph, FigPopulationWorker>()

class PageWorker implements FigPopulationWorker {
  readonly #loads = new Map<string, PageLoad>()
  readonly #unwatch: () => void
  #hasEnded = false
  #isClosed = false
  /** Whether the layers that change now are the worker's own. */
  #isApplying = false

  constructor(
    readonly graph: SceneGraph,
    readonly reader: FigPageReader
  ) {
    // The worker's copy of the document is out of date with the first edit, and so is what it
    // would send. Layout is no edit: it follows from the layers, which are the same in both.
    this.#unwatch = onLayerChange(graph, () => {
      if (!this.#isApplying && !graph.isApplyingLayout) this.#end('edited')
    })
    reader.worker.onerror = () => this.#end('broken')
    reader.port.onmessage = ({ data }: MessageEvent<FigSessionResponse>) => {
      if ('requestId' in data && data.type !== 'archive-answer') this.#receive(data)
    }
    reader.port.start()
  }

  async populate(pageId: string, signal?: AbortSignal): Promise<boolean | null> {
    const step = await this.#ask(pageId, false, signal)
    return step?.populated ?? null
  }

  populateStep(pageId: string, signal?: AbortSignal): Promise<FigPopulationStep | null> {
    return this.#ask(pageId, true, signal)
  }

  terminate(): void {
    if (this.#isClosed) return
    this.#isClosed = true
    tell({ event: 'terminated' })
    this.#end('closed')
    if (workers.get(this.graph) === this) workers.delete(this.graph)
  }

  /** Lets go of the worker. The pages it still owes then load without it. */
  #end(why: Ending): void {
    if (this.#hasEnded) return
    this.#hasEnded = true
    this.#unwatch()
    if (why === 'edited') tell({ event: 'stale', reason: 'graph-mutation' })
    if (why === 'refused' || why === 'broken') tell({ event: 'fallback', reason: 'worker-error' })
    for (const load of this.#loads.values()) load.end(null)
    // Without pages to load it can drop the records it decoded, which are most of its memory. One
    // that is stuck, or busy for nothing, would not even hear of it.
    const { port, stop } = this.reader
    if (why === 'broken' || why === 'given up') stop()
    else port.postMessage({ type: 'retire' })
  }

  async #ask(
    pageId: string,
    step: boolean,
    signal?: AbortSignal
  ): Promise<FigPopulationStep | null> {
    signal?.throwIfAborted()
    if (this.#hasEnded) return null
    const requestId = randomHex()
    return new Promise((resolve, reject) => {
      let silence: ReturnType<typeof setTimeout> | undefined
      const isAlive = () => {
        clearTimeout(silence)
        silence = setTimeout(() => this.#end('broken'), LONGEST_SILENCE_MS)
      }
      const giveUp = () => {
        reject(new DOMException('Aborted', 'AbortError'))
        this.#end('given up')
      }
      const end: PageLoad['end'] = (result) => {
        clearTimeout(silence)
        signal?.removeEventListener('abort', giveUp)
        this.#loads.delete(requestId)
        resolve(result)
      }
      this.#loads.set(requestId, { askedAt: performance.now(), isAlive, end })
      signal?.addEventListener('abort', giveUp, { once: true })
      isAlive()
      const { port } = this.reader
      const packs = this.graph.packsIdleNodes
      port.postMessage({ type: 'populate', requestId, pageId, step, packs })
    })
  }

  #receive(answer: FigPopulationAnswer): void {
    const load = this.#loads.get(answer.requestId)
    if (!load) return
    if (answer.type === 'population-progress') return load.isAlive()
    if (answer.type === 'population-error') return this.#end('refused')
    const { delta, checkpoint, populated, pageComplete } = answer
    const receivedAt = performance.now()
    this.#isApplying = true
    try {
      applyFigPopulationDelta(this.graph, delta)
      updateReaderRecovery(this.graph, checkpoint)
    } catch {
      return this.#end('broken')
    } finally {
      this.#isApplying = false
    }
    load.end({ populated, complete: pageComplete })
    const now = performance.now()
    const packed = delta.packed?.reduce((count, { ids }) => count + ids.length, 0)
    tell({
      event: 'populate',
      durationMs: now - load.askedAt,
      applyMs: now - receivedAt,
      created: packed ?? delta.created.length,
      updated: delta.updated.length,
      deleted: delta.deleted.length
    })
  }
}

/** Has the worker that read a document load its other pages too, unless it is too large. */
export function registerFigPopulationWorker(graph: SceneGraph, reader: FigPageReader): void {
  const { port } = reader
  if (graph.nodeCount > MOST_LAYERS) {
    tell({ event: 'fallback', reason: 'oversized' })
    port.postMessage({ type: 'retire' })
    return
  }
  workers.set(graph, new PageWorker(graph, reader))
  tell({ event: 'registered' })
}

export const figPopulationWorker = (graph: SceneGraph): FigPopulationWorker | undefined =>
  workers.get(graph)

/** Lets go of all that a document keeps of its file, as the document closes. */
export function releaseFigPopulationWorker(graph: SceneGraph): void {
  workers.get(graph)?.terminate()
  releaseReaderRecovery(graph)
  forgetOriginalFigArchive(graph)
  releaseFigArchive(graph)
}
