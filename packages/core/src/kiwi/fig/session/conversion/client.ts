import type { FigLayers } from '@kalka/engine'
import type { PlainLayerGroup, PlainLayerSource } from '@kalka/fig'

import type {
  ConversionRequest,
  ConversionResponse,
  ConversionSource
} from '#core/kiwi/fig/session/conversion/protocol'

const MOST_WORKERS = 4
/** Each worker holds a copy of the source, so a huge one gets fewer of them. */
const MOST_COPIED_BYTES = 256 * 1024 * 1024

export interface LayerConverter {
  /** Converts a group on one of the workers; rejects when that worker cannot. */
  convert(graphPageId: string, group: PlainLayerGroup): Promise<FigLayers>
  /** Stops the workers. Groups not converted yet reject. */
  dispose(): void
}

function joinBlobs(blobs: readonly Uint8Array[]): Pick<ConversionSource, 'blobs' | 'blobLengths'> {
  const blobLengths = Uint32Array.from(blobs, (blob) => blob.length)
  const joined = new Uint8Array(blobLengths.reduce((total, length) => total + length, 0))
  let at = 0
  for (const blob of blobs) {
    joined.set(blob, at)
    at += blob.length
  }
  return { blobs: joined, blobLengths }
}

/**
 * How many workers convert layers: the processor's cores but for the two the main thread and the
 * session's own worker keep busy.
 */
function workerCount(copiedBytes: number): number {
  const spare = navigator.hardwareConcurrency - 2
  return Math.min(MOST_WORKERS, spare, Math.floor(MOST_COPIED_BYTES / copiedBytes))
}

interface Waiting {
  resolve(layers: FigLayers): void
  reject(error: Error): void
}

function startWorker(source: ConversionSource, blobs: readonly Uint8Array[]) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const waiting: Waiting[] = []
  let stopped: Error | undefined
  const stop = (error: Error): void => {
    stopped ??= error
    worker.terminate()
    for (const { reject } of waiting.splice(0)) reject(error)
  }
  worker.onerror = (event) => stop(new Error(event.message || 'A conversion worker failed'))
  worker.onmessage = ({ data }: MessageEvent<ConversionResponse>) => {
    if (data.type === 'failed') {
      stop(new Error(data.error))
      return
    }
    const { keys, layers, failed } = data
    const shared = data.blobs.map((index) => blobs[index])
    waiting.shift()?.resolve({ batch: { keys, blobs: shared, layers }, failed })
  }
  worker.postMessage(source)
  return {
    stop,
    ask: (request: ConversionRequest) =>
      new Promise<FigLayers>((resolve, reject) => {
        if (stopped) {
          reject(stopped)
          return
        }
        waiting.push({ resolve, reject })
        worker.postMessage(request)
      })
  }
}

/**
 * At most `most` workers that convert an archive's plain layers side by side; undefined where there is no room
 * for any, or none can start.
 */
export function createLayerConverter(
  source: PlainLayerSource,
  most: number
): LayerConverter | undefined {
  if (typeof Worker === 'undefined') return undefined
  const joined = joinBlobs(source.blobs)
  const count = Math.min(most, workerCount(source.message.length + joined.blobs.length))
  if (count < 1) return undefined
  const { schema, message } = source
  const workers: Array<ReturnType<typeof startWorker>> = []
  const dispose = () => {
    for (const worker of workers) worker.stop(new Error('No longer needed'))
  }
  try {
    for (let index = 0; index < count; index++)
      workers.push(startWorker({ schema, message, ...joined }, source.blobs))
  } catch {
    dispose()
    return undefined
  }
  let next = 0
  return {
    convert: (graphPageId, { places }) => workers[next++ % count].ask({ graphPageId, places }),
    dispose
  }
}
