import { ref } from 'vue'

import type { DataTable } from '@kalka/core/editor'
import { commandMessages, locale, prototypeMessages } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import { createTauriFetch } from '@/app/tauri/http'
import { IS_TAURI } from '@/constants'

/** The most an API answer or a file may weigh: past it, it is not data for a mockup. */
const MAX_DATA_BYTES = 5 * 1024 * 1024
const LOAD_TIMEOUT_MS = 20_000

/** The "Fill with your data" dialog, opened from the canvas menu for the selection. */
export const dataFillDialog = {
  open: ref(false),
  /** The layers it fills, kept from when it opened. */
  ids: ref<string[]>([])
}

export function openDataFillDialog(store: EditorStore): void {
  dataFillDialog.ids.value = [...store.state.selectedIds]
  dataFillDialog.open.value = true
}

/**
 * Loads data from an API with a GET request. The desktop app sends it from the main process, so
 * an API that does not allow the page's origin still answers; the browser needs CORS.
 */
export async function loadDataFromURL(address: string, authorization = ''): Promise<string> {
  const url = new URL(address.trim())
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('http or https only')
  const headers = new Headers({ Accept: 'application/json, text/csv;q=0.9, */*;q=0.5' })
  if (authorization.trim()) headers.set('Authorization', authorization.trim())
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS)
  try {
    const init: RequestInit = { headers, signal: controller.signal }
    const response = await (IS_TAURI
      ? createTauriFetch({ maxResponseBytes: MAX_DATA_BYTES, timeoutMs: LOAD_TIMEOUT_MS })(
          url,
          init
        )
      : fetch(url, init))
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const text = await response.text()
    if (text.length > MAX_DATA_BYTES) throw new Error('the answer is too large')
    return text
  } finally {
    clearTimeout(timeout)
  }
}

/** Reads a CSV or JSON file someone picked. */
export async function readDataFile(file: File): Promise<string> {
  if (file.size > MAX_DATA_BYTES) throw new Error('the file is too large')
  return file.text()
}

/** Fills the layers with the rows in one undo step, which the notification can take back. */
export function fillWithData(
  store: EditorStore,
  ids: readonly string[],
  table: DataTable,
  columns: ReadonlyMap<string, string | null>
): void {
  const m = prototypeMessages.get()
  const changed = store.fillWithData(ids, table, columns, { locale: locale.get() })
  if (changed === 0) {
    toast.info(m.fillNothing)
    return
  }
  toast.info(m.filledWithData({ count: String(changed) }), {
    label: commandMessages.get().undo,
    run: () => store.undoAction()
  })
}
