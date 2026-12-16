import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'

import { CATALOG, type CatalogModelID } from './catalog'

/** One download at a time: what it is, how far it got, and how it ended. */
export interface DownloadState {
  id: CatalogModelID
  received: number
  total: number
  status: 'downloading' | 'done' | 'failed' | 'cancelled'
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>

let state: DownloadState | null = null
let controller: AbortController | null = null

export function downloadState(): DownloadState | null {
  return state
}

/**
 * Downloads a catalog model into `folder` beside the others Kalka keeps, through a `.part` file
 * so a half-downloaded model is never taken for a finished one. A second call while one runs
 * returns the running one's state.
 */
export function startDownload(id: CatalogModelID, folder: string, fetch: Fetch): DownloadState {
  if (state?.status === 'downloading') return state
  const model = CATALOG[id]
  const current: DownloadState = { id, received: 0, total: model.bytes, status: 'downloading' }
  state = current
  const abort = new AbortController()
  controller = abort
  const target = join(folder, model.file)
  const part = `${target}.part`
  void (async () => {
    try {
      await mkdir(folder, { recursive: true })
      const response = await fetch(model.url, { signal: abort.signal })
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
      const length = Number(response.headers.get('content-length'))
      if (length > 0) current.total = length
      const body = Readable.fromWeb(response.body as WebReadableStream<Uint8Array>)
      body.on('data', (chunk: Buffer) => {
        current.received += chunk.length
      })
      await pipeline(body, createWriteStream(part), { signal: abort.signal })
      await rename(part, target)
      current.status = 'done'
    } catch {
      current.status = abort.signal.aborted ? 'cancelled' : 'failed'
      await rm(part, { force: true })
    } finally {
      if (controller === abort) controller = null
    }
  })()
  return current
}

export function cancelDownload(): void {
  controller?.abort()
}
