import { setRemoteFileFetch } from '@kalka/core/tools'

import { readThroughPageReader } from '@/app/document/io/web/page'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'

/** The most the desktop app passes on of one file. */
const MAX_BYTES = 48 * 1024 * 1024

const desktopFetch = createTauriFetch({ maxResponseBytes: MAX_BYTES })

/**
 * Reads a file a page takes from another site. A browser asks the web app's own reader when the
 * site does not let other pages read its files; that reader passes on style sheets and pictures.
 */
async function readPageFile(address: string, init?: RequestInit): Promise<Response> {
  if (isTauri()) return desktopFetch(address, init)
  try {
    return await fetch(address, init)
  } catch (refusal) {
    if (init?.signal?.aborted) throw refusal
    const page = await readThroughPageReader(new URL(address), init, window.location.origin)
    if (!page) throw refusal
    return page
  }
}

// A page written into a document brings the files it takes from other sites with it.
setRemoteFileFetch(readPageFile)
