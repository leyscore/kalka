import type { Editor, EditorState } from '@kalka/core/editor'
import { exportFigFile } from '@kalka/core/io/formats/fig'
import {
  keepUnchangedKalkaFiles,
  writeKalkaArchive,
  writeKalkaFolder
} from '@kalka/core/io/formats/kalka'
import { figmaLosses } from '@kalka/fig'
import { loadCanvasKit } from '@kalka/vue'

import { createAutosave } from '@/app/document/autosave'
import { domRasterize } from '@/app/document/export/dom-raster'
import { createDocumentChanges } from '@/app/document/io/changes'
import {
  canHoldKalkaFolder,
  folderName,
  isKalkaFolderPath,
  kalkaFolderChangedOutside,
  readKalkaFolderBeforeSave
} from '@/app/document/io/kalka-folder'
import {
  documentNameFromFigPath,
  downloadNameFromPath,
  figDownloadName
} from '@/app/document/io/names'
import {
  chooseSaveAsTarget,
  createSaveActions,
  saveAsTargetName,
  type SaveAsTarget
} from '@/app/document/io/save'
import { createDocumentSourceState } from '@/app/document/io/source-state'
import {
  fileFormatForName,
  type DocumentFileFormat,
  type DocumentPayload,
  type DocumentSourceAccess
} from '@/app/document/io/types'
import { documentPlace } from '@/app/document/io/write'
import { createDocumentRecovery } from '@/app/document/recovery'
import { isRecoveryKeptElsewhere } from '@/app/document/recovery/kept-elsewhere'
import { recoveryEnabled } from '@/app/document/recovery/preferences'
import { restorableFilePath } from '@/app/document/recovery/source-path'
import { notificationMessages } from '@/app/i18n/notifications'
import type { StorageDocumentBinding, StorageProviderID } from '@/app/integrations/storage/types'
import { toast } from '@/app/shell/ui'
import { createCanvasId } from '@/app/storage/id'
import { isTauri } from '@/app/tauri/env'
import { IS_TAURI } from '@/constants'

type DocumentSourceState = EditorState & {
  documentName: string
  autosaveEnabled: boolean
}

export { createDocumentSourceState }

/** A `.fig` keeps Kalka's CSS for Kalka; Figma draws the layers without it. */
function warnFigmaLosses(graph: Editor['graph']): void {
  const losses = figmaLosses(graph)
  if (losses.length === 0) return
  const features = losses.map((loss) => loss.css).join(', ')
  toast.warning(notificationMessages.get().figmaLosses({ features }))
}

type DocumentSourceOptions = DocumentSourceAccess & {
  editor: Editor
  state: DocumentSourceState
  stopWatchingFile: () => void
  startWatchingFile: () => Promise<void>
  /** Told when an autosave finds that another app changed the document's folder since. */
  onChangedOutside: () => void
  getRenderer: () => Editor['renderer']
  getSourceFormat: () => DocumentFileFormat
  setSourceFormat: (format: DocumentFileFormat) => void
}

export function createDocumentSourceActions({
  editor,
  state,
  stopWatchingFile,
  startWatchingFile,
  onChangedOutside,
  getFileHandle,
  setFileHandle,
  getFilePath,
  setFilePath,
  getDownloadName,
  setDownloadName,
  getStorageBinding,
  setStorageBinding,
  setSourceIdentity,
  getSavedVersion,
  setSavedVersion,
  setLastWriteTime,
  getRenderer,
  getSourceFormat,
  setSourceFormat
}: DocumentSourceOptions) {
  const changes = createDocumentChanges(editor)
  /**
   * Whether another app changed the document's place while edits here were unsaved. Only the
   * person may replace its version then, by saving; an autosave would do it seconds after they
   * were told.
   */
  let held = false

  async function saveAndTrack(save: () => Promise<boolean>) {
    const revision = changes.capture()
    const saved = await save()
    if (saved) {
      changes.markSaved(revision)
      held = false
    }
    return saved
  }

  /**
   * A Kalka folder's files for a save into it: what did not change keeps the bytes the folder has,
   * hand edits included, so Git shows only the save's own changes.
   */
  async function buildFolderFiles() {
    const folder = getFilePath()
    const written = await writeKalkaFolder(editor.graph)
    if (!folder || !IS_TAURI) return written
    const previous = await readKalkaFolderBeforeSave(folder, written)
    return keepUnchangedKalkaFiles(editor.graph, written, previous)
  }

  /** The document as its source saves it: a `.fig`, a `.kalka`, or a Kalka folder's files. */
  async function buildDocumentFile(): Promise<DocumentPayload> {
    const format = getSourceFormat()
    if (format === 'kalka-folder') return { kind: 'folder', files: await buildFolderFiles() }
    if (format === 'kalka') return writeKalkaArchive(editor.graph)
    // The desktop app draws the thumbnail with the browser, as the canvas; CanvasKit otherwise,
    // loaded for it.
    const renderer = IS_TAURI ? getRenderer() : await loadCanvasKit(editor)
    return exportFigFile(editor.graph, {
      ck: renderer?.ck,
      renderer: renderer ?? undefined,
      rasterize: domRasterize,
      pageId: state.currentPageId,
      documentName: state.documentName
    })
  }

  function buildRecoveryFigFile() {
    // Skia draws the thumbnail a draft's card on Home shows, when something already loaded it.
    const renderer = getRenderer()
    return exportFigFile(editor.graph, {
      ck: renderer?.ck,
      renderer: renderer ?? undefined,
      pageId: state.currentPageId,
      documentName: state.documentName
    })
  }

  const recovery = createDocumentRecovery({
    state,
    version: changes.capture,
    isEnabled: () => recoveryEnabled.value,
    buildFigFile: buildRecoveryFigFile,
    isAutosaved: () =>
      isRecoveryKeptElsewhere(state) ||
      (state.autosaveEnabled &&
        !held &&
        !autosave.isFailing() &&
        (!!getFileHandle() || !!getFilePath() || !!getStorageBinding())),
    sourcePath: () => restorableFilePath(getFilePath())
  })

  const { saveFigFile, writeFile } = createSaveActions({
    state,
    version: changes.capture,
    buildFigFile: buildDocumentFile,
    getFilePath,
    setFilePath,
    getFileHandle,
    setFileHandle,
    getDownloadName,
    setDownloadName,
    getStorageBinding,
    setStorageBinding,
    setSourceIdentity,
    setSavedVersion,
    setLastWriteTime,
    onWriteSuccess: (version) => recovery.markProtectedVersion(version),
    onDownloadSuccess: (version) => recovery.markProtectedVersion(version),
    saveAs: () => saveFigFileAs()
  })

  /** The file is behind now: what it lacks is kept for recovery until a save succeeds. */
  function reportAutosaveFailure(failure: unknown) {
    toast.error(
      notificationMessages.get().autosaveFailed({
        name: state.documentName || 'Untitled',
        error: failure instanceof Error ? failure.message : String(failure)
      })
    )
    recovery.persistNow().catch((cause) => console.warn('[Recovery] Snapshot failed:', cause))
  }

  const autosave = createAutosave({
    state,
    version: changes.capture,
    getSavedVersion,
    hasWritableSource: () =>
      !held && (!!getFileHandle() || !!getFilePath() || !!getStorageBinding()),
    saveCurrentDocument: async (version) => {
      const folder = getSourceFormat() === 'kalka-folder' ? getFilePath() : null
      // The watch tells of a change a moment late, or never on some disks.
      if (folder && isTauri() && (await kalkaFolderChangedOutside(folder)))
        return onChangedOutside()
      const revision = changes.capture()
      const place = documentPlace({ getFilePath, getFileHandle, getStorageBinding })
      const data = await buildDocumentFile()
      if (await writeFile(data, version, place)) changes.markSaved(revision)
    },
    onFailure: reportAutosaveFailure
  })

  /** Leaves another app's version in place until the person saves over it or reloads. */
  function holdAutosave() {
    held = true
    recovery.persistNow().catch((cause) => console.warn('[Recovery] Snapshot failed:', cause))
  }

  /** The document as it is now is saved: nothing to autosave, and nothing to recover. */
  function markDocumentSaved() {
    held = false
    changes.markSaved()
    setSavedVersion(changes.capture())
    void recovery.markProtectedVersion(changes.capture())
  }

  function setDocumentSource(
    fileName: string,
    sourceFormat: string,
    handle?: FileSystemFileHandle,
    path?: string
  ) {
    stopWatchingFile()
    setStorageBinding(null)
    const isFig = sourceFormat === 'fig'
    const isKalka = sourceFormat === 'kalka'
    // A Kalka folder opens as the `.kalka` file it zips to, with the folder as its path.
    const isFolder = isKalka && isKalkaFolderPath(path ?? null)
    const savesInPlace = isFig || isKalka
    if (isFolder) setSourceFormat('kalka-folder')
    else setSourceFormat(isKalka ? 'kalka' : 'fig')
    setFileHandle(savesInPlace ? (handle ?? null) : null)
    setFilePath(savesInPlace ? (path ?? null) : null)
    setDownloadName(figDownloadName(fileName, sourceFormat))
    setSourceIdentity({ handle: handle ?? null, path: path ?? null })
    markDocumentSaved()
    if (savesInPlace && (handle || path)) {
      void startWatchingFile()
    }
  }

  function setStorageDocumentSource(binding: StorageDocumentBinding, documentName: string) {
    stopWatchingFile()
    setSourceFormat('fig')
    setFileHandle(null)
    setFilePath(null)
    setDownloadName(`${documentName}.fig`)
    setSourceIdentity({ handle: null, path: null })
    setStorageBinding(binding)
    state.documentName = documentName
    state.autosaveEnabled = true
    markDocumentSaved()
  }

  function setPlannedFilePath(path: string) {
    stopWatchingFile()
    setStorageBinding(null)
    setSourceFormat(fileFormatForName(path))
    setFileHandle(null)
    setFilePath(path)
    const downloadName = downloadNameFromPath(path)
    setDownloadName(downloadName)
    state.documentName = documentNameFromFigPath(downloadName)
  }

  let retargeting = false

  /**
   * Save to a new target; when the write fails, the document keeps the source it had. A second
   * retarget while one is in flight is refused, so a failure never restores another save's target.
   */
  async function saveToNewTarget(planTarget: () => void): Promise<boolean> {
    if (retargeting) return false
    retargeting = true
    const previous = {
      filePath: getFilePath(),
      fileHandle: getFileHandle(),
      storageBinding: getStorageBinding(),
      downloadName: getDownloadName(),
      documentName: state.documentName,
      sourceFormat: getSourceFormat()
    }
    const restore = () => {
      setSourceFormat(previous.sourceFormat)
      setStorageBinding(previous.storageBinding)
      setFileHandle(previous.fileHandle)
      setFilePath(previous.filePath)
      setDownloadName(previous.downloadName)
      state.documentName = previous.documentName
      if (previous.filePath || previous.fileHandle) void startWatchingFile()
    }
    planTarget()
    try {
      const saved = await saveAndTrack(saveFigFile)
      if (!saved) restore()
      return saved
    } catch (error) {
      restore()
      throw error
    } finally {
      retargeting = false
    }
  }

  /** Points the document at a Save As target, in the format its file name says. */
  function planSaveAsTarget(target: SaveAsTarget) {
    stopWatchingFile()
    setStorageBinding(null)
    const name = saveAsTargetName(target)
    setSourceFormat(fileFormatForName(name))
    setFilePath(target.kind === 'path' ? target.path : null)
    setFileHandle(target.kind === 'handle' ? target.handle : null)
    if (target.kind === 'download') setDownloadName(name)
    state.documentName = documentNameFromFigPath(name)
  }

  /**
   * Saves to a place the person picks. A failed write keeps the place, name and format the
   * document had, as any save to a new target does.
   */
  async function saveFigFileAs(): Promise<boolean> {
    const target = await chooseSaveAsTarget(getDownloadName())
    if (!target) return false
    const saved = await saveToNewTarget(() => planSaveAsTarget(target))
    if (!saved) return false
    if (target.kind !== 'download') void startWatchingFile()
    if (fileFormatForName(saveAsTargetName(target)) === 'fig') warnFigmaLosses(editor.graph)
    return true
  }

  async function saveFigFileToPath(path: string): Promise<boolean> {
    const saved = await saveToNewTarget(() => setPlannedFilePath(path))
    if (saved) void startWatchingFile()
    return saved
  }

  /** Upload the document to storage as a new stored document and keep editing it there. */
  async function saveFigFileToStorage(providerId: StorageProviderID): Promise<boolean> {
    const saved = await saveToNewTarget(() => {
      stopWatchingFile()
      setFileHandle(null)
      setFilePath(null)
      setDownloadName(`${state.documentName}.fig`)
      setSourceFormat('fig')
      setStorageBinding({ providerId, documentId: createCanvasId() })
    })
    if (saved) {
      setSourceIdentity({ handle: null, path: null })
      state.autosaveEnabled = true
    }
    return saved
  }

  /** Save the document as a Kalka folder and keep editing it there. */
  async function saveKalkaFolderToPath(folder: string): Promise<boolean> {
    // Saving again into the folder the document already lives in needs no check.
    if (folder !== getFilePath() && !(await canHoldKalkaFolder(folder))) {
      toast.error(notificationMessages.get().folderNotEmpty({ name: folderName(folder) }))
      return false
    }
    const saved = await saveToNewTarget(() => {
      stopWatchingFile()
      setStorageBinding(null)
      setFileHandle(null)
      setFilePath(folder)
      state.documentName = folderName(folder)
      setDownloadName(`${state.documentName}.kalka`)
      setSourceFormat('kalka-folder')
    })
    if (saved) {
      setSourceIdentity({ handle: null, path: folder })
      void startWatchingFile()
    }
    return saved
  }

  function startWatchingCurrentFile() {
    void startWatchingFile()
  }

  function disposeDocumentIO() {
    changes.dispose()
    stopWatchingFile()
    autosave.disposeAutosave()
    recovery.disposeRecovery()
  }

  return {
    setDocumentSource,
    setStorageDocumentSource,
    setPlannedFilePath,
    saveFigFileToPath,
    saveKalkaFolderToPath,
    saveFigFileToStorage,
    startWatchingCurrentFile,
    disposeDocumentIO,
    saveFigFile: () => saveAndTrack(saveFigFile),
    // Saving to the new target records the saved revision itself.
    saveFigFileAs,
    hasUnsavedChanges: changes.hasUnsavedChanges,
    markDocumentSaved,
    holdAutosave,
    getStorageBinding,
    getRecoveryId: () => recovery.getRecoveryId(),
    /**
     * Takes over a restored snapshot. It is unsaved work unless recovery is where the document
     * lives, as for a draft, which then opens as it was left rather than marked modified.
     */
    adoptRecoverySnapshot: (id: string, unsaved = true) => {
      if (unsaved) changes.markChanged()
      // Recovery holds this state; only the record of changes is reset, not the snapshot.
      else changes.markSaved()
      return recovery.adoptRecoverySnapshot(id)
    },
    persistRecoveryNow: () => recovery.persistNow(),
    discardRecovery: () => recovery.discardRecovery()
  }
}
