import type { Editor, EditorState } from '@kalka/core/editor'
import type { ClaudeDesignFile } from '@kalka/core/io/formats/claude-design'
import { prefetchFigmaSchema } from '@kalka/core/kiwi'

import { openClaudeDesignProject } from '@/app/document/io/claude-design/open'
import {
  importPageText,
  openPageFile,
  type ImportPageOptions,
  type OpenPageOptions
} from '@/app/document/io/dom'
import { openDocumentFile, type OpeningEditor } from '@/app/document/io/open'
import { createOutsideChangeHandler } from '@/app/document/io/outside-change'
import { reloadDocument } from '@/app/document/io/reload'
import { createDocumentSaving } from '@/app/document/io/saving'
import { fitPageTop, nextFrame, type ViewportSize } from '@/app/document/io/viewport'
import { createPlaceWatcher } from '@/app/document/io/watch'
import type {
  EditorPreparationController,
  EditorPreparationHandle
} from '@/app/editor/preparation/controller'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

interface DocumentIOSetup {
  editor: Editor
  state: EditorState & Record<'documentName', string> & Record<'autosaveEnabled', boolean>
  /** The canvas, whose size is filled in as it is measured. */
  viewportSize: ViewportSize
  preparationController: EditorPreparationController
}

/** Opening, saving, watching and recovering the document one editor holds. */
export function createDocumentIOActions({
  editor,
  state,
  viewportSize,
  preparationController
}: DocumentIOSetup) {
  void prefetchFigmaSchema()

  const onChangedOutside = createOutsideChangeHandler({
    hasUnsavedChanges: () => saving.hasUnsavedChanges(),
    reload: () => void reloadFromDisk(),
    warn(run) {
      holdAutosave()
      const { fileChangedOutside, reloadFromDisk: label } = notificationMessages.get()
      toast.warning(fileChangedOutside({ name: state.documentName || 'Untitled' }), {
        label,
        run
      })
    }
  })
  const watcher = createPlaceWatcher(onChangedOutside)
  const { getPlace, holdAutosave, ...saving } = createDocumentSaving({
    editor,
    state,
    watcher,
    onChangedOutside
  })

  /** Reads the document again from where it is saved, such as after a version was restored. */
  function reloadFromDisk(): Promise<void> {
    const { markDocumentSaved } = saving
    return reloadDocument({
      editor,
      state,
      place: getPlace,
      markDocumentSaved,
      preparationController
    })
  }

  async function fitCurrentPageToViewport(): Promise<void> {
    await nextFrame()
    editor.zoomToFit()
  }

  /** Shows the first screen of the page; see `fitPageTop`. */
  async function fitPageTopToViewport(): Promise<void> {
    await nextFrame()
    fitPageTop(editor, viewportSize)
  }

  const into: OpeningEditor = {
    editor,
    state,
    preparationController,
    setDocumentSource: saving.setDocumentSource,
    fitCurrentPageToViewport,
    fitPageTopToViewport
  }

  return {
    ...saving,
    reloadFromDisk,
    setViewportSize(width: number, height: number): void {
      Object.assign(viewportSize, { width, height })
    },
    fitCurrentPageToViewport,
    fitPageTopToViewport,
    async openFigFile(file: File, handle?: FileSystemFileHandle, path?: string): Promise<void> {
      await openDocumentFile(into, 'fig', file, handle, path)
    },
    /** A `.kalka` file: the files of a Kalka folder in one archive. */
    async openKalkaFile(file: File): Promise<void> {
      await openDocumentFile(into, 'kalka', file)
    },
    openDOMFile: (file: File, options?: OpenPageOptions) => openPageFile(into, file, options),
    importDOMText: (html: string, options?: ImportPageOptions) =>
      importPageText(into, html, options),
    openClaudeDesign: (
      source: File | readonly ClaudeDesignFile[],
      name: string,
      preparation?: EditorPreparationHandle
    ) => openClaudeDesignProject(into, source, name, preparation)
  }
}
