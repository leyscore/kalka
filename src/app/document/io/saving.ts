import type { Editor } from '@kalka/core/editor'
import { DocumentTooLargeError } from '@kalka/core/io/formats/fig'
import { figmaLosses } from '@kalka/fig'

import { createAutosave } from '@/app/document/autosave'
import { createDocumentChanges } from '@/app/document/io/changes'
import { createDocumentContents } from '@/app/document/io/contents'
import { downloadBlob } from '@/app/document/io/download'
import { createHomePicture } from '@/app/document/io/home-picture'
import {
  canHoldKalkaFolder,
  folderName,
  kalkaFolderChangedOutside
} from '@/app/document/io/kalka-folder'
import type { DocumentSource } from '@/app/document/io/open'
import { pickSavePlace } from '@/app/document/io/pick'
import {
  documentNameOf,
  fileAtPath,
  hasOwnPlace,
  isWritablePlace,
  NO_SOURCE,
  placeOfOpened,
  placePath,
  sourceOfPlace,
  type DocumentPlace,
  type DocumentSourceIdentity
} from '@/app/document/io/place'
import type { createPlaceWatcher } from '@/app/document/io/watch'
import { createPlaceWriter } from '@/app/document/io/write'
import { createDocumentRecovery } from '@/app/document/recovery'
import { isRecoveryKeptElsewhere } from '@/app/document/recovery/kept-elsewhere'
import { recoveryEnabled } from '@/app/document/recovery/preferences'
import { restorableFilePath } from '@/app/document/recovery/source-path'
import { notificationMessages } from '@/app/i18n/notifications'
import type { StorageDocumentBinding, StorageProviderID } from '@/app/integrations/storage/types'
import { errorFacts } from '@/app/runtime/error'
import { randomUUID } from '@/app/runtime/uuid'
import { toast } from '@/app/shell/ui'

interface SavingOptions {
  editor: Editor
  state: { documentName: string; autosaveEnabled: boolean }
  watcher: ReturnType<typeof createPlaceWatcher>
  /** Told when an autosave finds that another app changed the place since. */
  onChangedOutside: () => void
}

/** A `.fig` keeps Kalka's CSS for Kalka; Figma draws the layers without it. */
function warnFigmaLosses(graph: Editor['graph']): void {
  const features = figmaLosses(graph).map(({ css }) => css)
  if (features.length > 0)
    toast.warning(notificationMessages.get().figmaLosses({ features: features.join(', ') }))
}

/**
 * Where the document is saved, and everything that keeps it there: Save, Save As, autosave, and
 * recovery for what no file holds yet.
 */
export function createDocumentSaving({ editor, state, watcher, onChangedOutside }: SavingOptions) {
  const changes = createDocumentChanges(editor)
  const contents = createDocumentContents(editor, state)
  const writeTo = createPlaceWriter({
    contents,
    documentName: () => state.documentName,
    onOwnWrite: watcher.noteOwnWrite
  })
  const picture = createHomePicture(editor)
  let place: DocumentPlace = { kind: 'none' }
  let source: DocumentSourceIdentity = NO_SOURCE
  /** Whether a save to another place is under way. */
  let moving = false
  /**
   * Whether another app changed the place while edits here were unsaved. Only the person may
   * replace its version then, by saving; an autosave would do it seconds after they were told.
   */
  let held = false

  const recovery = createDocumentRecovery({
    documentName: () => state.documentName,
    revision: changes.revision,
    build: contents.snapshot,
    isEnabled: () => recoveryEnabled.value,
    isKeptElsewhere: () =>
      isRecoveryKeptElsewhere(state) ||
      (state.autosaveEnabled && isWritablePlace(place) && !held && !autosave.isFailing()),
    sourcePath: () => (place.kind === 'file' ? restorableFilePath(place.path) : null)
  })

  const autosave = createAutosave({
    revision: changes.revision,
    isDue: () =>
      state.autosaveEnabled &&
      !held &&
      hasOwnPlace(place) &&
      changes.revision() > changes.savedRevision(),
    save: async () => {
      // The watch tells of a change a moment late, or never on some disks.
      if (place.kind === 'folder' && (await kalkaFolderChangedOutside(place.path)))
        return onChangedOutside()
      const revision = changes.capture()
      const target = place
      if (!(await writeTo(target))) return
      picture.saved(target)
      await settle(revision)
    },
    onFailure: (failure) => {
      const { message } = errorFacts(failure)
      const name = state.documentName || 'Untitled'
      toast.error(notificationMessages.get().autosaveFailed({ name, error: message }))
      // The file is behind now: what it lacks is kept for recovery until a save succeeds.
      recovery.keepNow().catch((error) => console.warn('[Recovery] Snapshot failed:', error))
    }
  })

  /** The document as it was at `revision` is safe where it is saved. */
  async function settle(revision: number): Promise<void> {
    changes.markSaved(revision)
    held = false
    try {
      await recovery.release(revision)
    } catch (error) {
      console.warn('[Recovery] Could not drop the snapshot of a saved document:', error)
    }
  }

  /** Points the document at a place, with nothing written there yet. */
  function moveTo(next: DocumentPlace, documentName = state.documentName): void {
    watcher.stop()
    place = next
    held = false
    state.documentName = documentName
  }

  /** Leaves another app's version in place until the person saves over it or reloads. */
  function holdAutosave(): void {
    held = true
    recovery.keepNow().catch((error) => console.warn('[Recovery] Snapshot failed:', error))
  }

  /** The document, as it is now, is what its place holds: nothing to save, nothing to recover. */
  function markDocumentSaved(): void {
    void settle(changes.capture())
  }

  async function download(name: string, format: 'fig' | 'kalka'): Promise<boolean> {
    const revision = changes.capture()
    downloadBlob(await contents.file(format), name, 'application/octet-stream')
    await settle(revision)
    return true
  }

  async function saveFigFile(): Promise<boolean> {
    const target = place
    if (target.kind === 'none') return saveFigFileAs()
    if (target.kind === 'download') return download(target.name, target.format)
    const revision = changes.capture()
    if (await writeTo(target)) {
      source = sourceOfPlace(target)
      picture.saved(target)
      await settle(revision)
      return true
    }
    // A file opened from a link in the browser cannot be written there: Save downloads a copy.
    if (moving || target.kind !== 'file') return false
    return download(target.name, target.format)
  }

  /**
   * Saves to another place, where the document then lives. Unless that works it keeps the place
   * and the name it had. One move at a time, so a failed one never puts back another's place.
   */
  async function saveIn(next: DocumentPlace, documentName?: string): Promise<boolean> {
    if (moving) return false
    moving = true
    const before = { place, documentName: state.documentName }
    let saved = false
    try {
      moveTo(next, documentName)
      saved = await saveFigFile()
    } catch (error) {
      if (!(error instanceof DocumentTooLargeError)) throw error
      toast.error(notificationMessages.get().documentTooLarge({ name: before.documentName }))
    } finally {
      moving = false
      if (!saved) moveTo(before.place, before.documentName)
      watcher.follow(place)
    }
    return saved
  }

  async function saveFigFileAs(): Promise<boolean> {
    const picked = await pickSavePlace(place)
    if (!picked || !(await saveIn(picked, documentNameOf(picked.name)))) return false
    if (picked.format === 'fig') warnFigmaLosses(editor.graph)
    return true
  }

  function saveFigFileToPath(path: string): Promise<boolean> {
    const file = fileAtPath(path)
    return saveIn(file, documentNameOf(file.name))
  }

  /** Saves the document as a Kalka folder and keeps editing it there. */
  async function saveKalkaFolderToPath(path: string): Promise<boolean> {
    // Saving again into the folder the document already lives in needs no check.
    if (path !== placePath(place) && !(await canHoldKalkaFolder(path))) {
      toast.error(notificationMessages.get().folderNotEmpty({ name: folderName(path) }))
      return false
    }
    return saveIn({ kind: 'folder', path }, folderName(path))
  }

  /** Uploads the document to storage as a new stored document and keeps editing it there. */
  async function saveFigFileToStorage(providerId: StorageProviderID): Promise<boolean> {
    const binding = { providerId, documentId: randomUUID() }
    const saved = await saveIn({ kind: 'storage', binding })
    if (saved) state.autosaveEnabled = true
    return saved
  }

  /** Ties a document that was just opened to the file it came from. */
  function setDocumentSource(opened: DocumentSource): void {
    moveTo(placeOfOpened(opened))
    source = { handle: opened.handle ?? null, path: opened.path ?? null }
    markDocumentSaved()
    watcher.follow(place)
  }

  function setStorageDocumentSource(binding: StorageDocumentBinding, documentName: string): void {
    moveTo({ kind: 'storage', binding }, documentName)
    source = NO_SOURCE
    state.autosaveEnabled = true
    markDocumentSaved()
  }

  return {
    getPlace: () => place,
    getDocumentFilePath: () => placePath(place),
    getSourceIdentity: () => source,
    getStorageBinding: () => (place.kind === 'storage' ? place.binding : null),
    /** When false, saving has to ask where first. */
    hasWritableSource: () => hasOwnPlace(place),
    hasUnsavedChanges: changes.hasUnsavedChanges,
    markDocumentSaved,
    holdAutosave,
    setDocumentSource,
    setStorageDocumentSource,
    /** Where the next save goes, with the document still unsaved there. */
    setPlannedFilePath(path: string): void {
      const file = fileAtPath(path)
      moveTo(file, documentNameOf(file.name))
    },
    saveFigFile,
    saveFigFileAs,
    saveFigFileToPath,
    saveKalkaFolderToPath,
    saveFigFileToStorage,
    getRecoveryId: recovery.id,
    /**
     * Takes over a restored snapshot. It is unsaved work unless recovery is where the document
     * lives, as for a draft, which then opens as it was left rather than marked modified.
     */
    adoptRecoverySnapshot(id: string, unsaved = true): Promise<void> {
      if (unsaved) changes.markChanged()
      // Recovery holds this state; only the record of changes is reset, not the snapshot.
      else changes.markSaved()
      return recovery.adopt(id)
    },
    persistRecoveryNow: recovery.keepNow,
    discardRecovery: recovery.discard,
    disposeDocumentIO: (): void => {
      changes.dispose()
      watcher.stop()
      autosave.dispose()
      recovery.dispose()
      picture.dispose()
    }
  }
}
