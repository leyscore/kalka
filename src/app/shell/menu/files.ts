/** Opening documents, for the menus and every other place that opens one. */
export { openDesignFile, openDesignFileBatch } from '@/app/shell/open-files/batch'
export {
  chooseTauriOpenPaths,
  importClaudeDesignDialog,
  openFileDialog,
  openFolderDialog,
  saveAsFolderDialog
} from '@/app/shell/open-files/dialogs'
export { openBrowserFileFromURL } from '@/app/shell/open-files/link'
export {
  RemoteFileNotPageError,
  RemoteFileStatusError,
  RemoteFileUnreachableError
} from '@/app/shell/open-files/link-errors'
export {
  activateTabForPath,
  openFileFromPath,
  openFolderFromPath,
  readTauriDesignFile
} from '@/app/shell/open-files/path'
