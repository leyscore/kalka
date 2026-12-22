import { useEventListener } from '@vueuse/core'

import { filterCanvasFiles } from '@kalka/vue'

import { openDesignFile, openDesignFileBatch } from '@/app/shell/menu/files'

function carriesFiles({ dataTransfer }: DragEvent): boolean {
  return dataTransfer?.types.includes('Files') ?? false
}

/** A file handle lets the tab save back to the dropped file; only Chromium provides one. */
async function requestHandle(item: DataTransferItem): Promise<FileSystemFileHandle | undefined> {
  const handle = await item.getAsFileSystemHandle?.().catch(() => null)
  return handle instanceof FileSystemFileHandle ? handle : undefined
}

/**
 * The dropped documents and their handles. The drag data is only readable while the drop event
 * runs, so every file and handle is asked for before anything awaits. Each file is classified
 * itself: `getAsFile()` may return a new `File`, not one of the transfer's `files`.
 */
function droppedDocuments({ items }: DataTransfer) {
  return Array.from(items).flatMap((item) => {
    const file = item.kind === 'file' ? item.getAsFile() : null
    if (!file || filterCanvasFiles([file]).length > 0) return []
    return [{ file, handle: requestHandle(item) }]
  })
}

/**
 * Makes the whole window a place to drop documents, each opening in a tab of its own. A file
 * Kalka cannot read is reported too. What the canvas can place, a picture or an SVG, is its own.
 */
export function useDocumentDrop() {
  useEventListener(window, 'dragover', (event) => {
    if (!event.dataTransfer || !carriesFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  })

  useEventListener(window, 'drop', (event) => {
    if (!event.dataTransfer || !carriesFiles(event)) return
    // Without this the browser would navigate away to show the file.
    event.preventDefault()
    void openDesignFileBatch(
      droppedDocuments(event.dataTransfer),
      ({ file }) => file.name,
      async ({ file, handle }) => openDesignFile(file, await handle)
    )
  })
}
