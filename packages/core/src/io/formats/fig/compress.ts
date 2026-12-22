import { writeFigArchive, type WriteFigArchiveInput } from '@kalka/fig'

import { IS_BROWSER } from '#core/constants/environment'

/** Packs a `.fig`, away from the page's own thread where there is a worker to do it. */
export async function packFigArchive(contents: WriteFigArchiveInput): Promise<Uint8Array> {
  if (!IS_BROWSER || typeof Worker === 'undefined') return writeFigArchive(contents)
  const worker = new Worker(new URL('./export-worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Uint8Array>) => resolve(data)
      worker.onerror = ({ message }) => reject(new Error(message))
      // Copied, not transferred: these arrays are views of buffers the next save still reads.
      worker.postMessage(contents)
    })
  } finally {
    worker.terminate()
  }
}
