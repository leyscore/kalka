/**
 * The browser's own Save dialog. Only Chromium has one that hands back a file to write; elsewhere
 * files are downloaded. Nothing else in the app looks for the API itself.
 */
function saveDialog() {
  return typeof window === 'undefined' ? undefined : window.showSaveFilePicker?.bind(window)
}

/** Whether the browser can save a file where the person chooses. */
export function supportsFileSystemAccess(): boolean {
  return saveDialog() !== undefined
}

/**
 * Asks where to save, in the browser's own dialog. Null where there is none; it rejects with an
 * `AbortError` when the person cancels, which is not a failure.
 */
export async function pickBrowserSaveFile(
  options: FilePickerOptions
): Promise<FileSystemFileHandle | null> {
  return (await saveDialog()?.(options)) ?? null
}

/**
 * Asks to write a file opened in the browser, which the open picker grants for reading only.
 * It must run during a click: autosave writes later, without one, and the browser would refuse
 * its first write. True when the file may be written, or the browser asks nothing.
 */
export async function requestWriteAccess(handle: FileSystemFileHandle): Promise<boolean> {
  if (!handle.requestPermission) return true
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'
}
