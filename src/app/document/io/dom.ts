import type { Editor, EditorState } from '@kalka/core/editor'
import { browserHTMLToSceneGraph } from '@kalka/dom-css/browser'

import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import { yieldToUI } from '@/app/document/io/browser'
import { applyImportedDocument } from '@/app/document/io/imported-document'
import { linkedStylesheets, pageFontFaces, webFontCSS } from '@/app/document/io/web/fonts'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

type OpenDOMDocumentState = EditorState & {
  documentName: string
}

type OpenDOMFileOptions = {
  editor: Editor
  state: OpenDOMDocumentState
  setDocumentSource: (
    fileName: string,
    sourceFormat: string,
    handle?: FileSystemFileHandle,
    path?: string
  ) => void
  fitCurrentPageToViewport: () => Promise<void>
  /** Frames the top of an opened page across the view. */
  fitPageTopToViewport: () => Promise<void>
  preparationController: EditorPreparationController
}

type DOMImportOptions = {
  cssText?: string
  handle?: FileSystemFileHandle
  path?: string
  preparation?: EditorPreparationHandle
}

type DOMTextImportOptions = {
  cssText?: string
  documentName?: string
  /** The window width the page is laid out at; a desktop width when left out. */
  viewportWidth?: number
  /** Opens on the page's first screen rather than the whole page fitted. */
  frameTop?: boolean
}

/** Pasted pages lay out at the desktop artboard width, as their authors mostly designed them. */
const IMPORT_VIEWPORT_WIDTH = 1440

export function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Marks a load as failed and records why, for an import or open of DOM/CSS: what the person sees
 * is up to the caller.
 */
export function failDOMLoad(
  load: Pick<EditorPreparationHandle, 'fail'>,
  error: unknown,
  operation: 'import' | 'open'
): void {
  const diagnostic = describeDiagnosticError(error)
  load.fail({
    code: 'decode-failed',
    message: errorDetail(error),
    retryable: diagnostic.retryable ?? true
  })
  recordDocumentFailure({
    operation,
    format: 'dom-css',
    ...diagnostic,
    retryable: diagnostic.retryable
  })
}

function documentNameFor(file: File): string {
  return file.name.replace(/\.(html?|xhtml)$/i, '')
}

export function createDOMOpenActions({
  editor,
  state,
  setDocumentSource,
  fitCurrentPageToViewport,
  fitPageTopToViewport,
  preparationController
}: OpenDOMFileOptions) {
  async function applyDOMText(
    html: string,
    options: DOMTextImportOptions,
    load: ReturnType<EditorPreparationController['begin']>
  ) {
    await yieldToUI()
    const pageName = options.documentName ?? 'DOM Import'
    load.update({ phase: 'decoding', detail: pageName })
    // The web fonts a page links measure its text, as they do in a paste.
    const cssText = options.cssText ?? ((await webFontCSS(linkedStylesheets(html))) || undefined)
    const graph = await browserHTMLToSceneGraph(html, {
      cssText,
      pageName,
      compute: { viewportWidth: options.viewportWidth ?? IMPORT_VIEWPORT_WIDTH },
      signal: load.signal
    })
    for (const font of await pageFontFaces(html)) graph.setProjectFont(font)
    load.signal.throwIfAborted()
    await yieldToUI()
    await applyImportedDocument(editor, graph, load)
    state.documentName = pageName
    await (options.frameTop ? fitPageTopToViewport() : fitCurrentPageToViewport())
    editor.requestRender()
    return pageName
  }

  async function importDOMText(html: string, options: DOMTextImportOptions = {}) {
    const load = preparationController.begin({
      kind: 'dom-import',
      subject: options.documentName ?? 'DOM Import'
    })
    let succeeded = false
    try {
      const pageName = await applyDOMText(html, options, load)
      setDocumentSource(`${pageName}.html`, 'html')
      toast.info(notificationMessages.get().importedDOMCSS)
      succeeded = true
    } catch (e) {
      if (load.signal.aborted) throw e
      failDOMLoad(load, e, 'import')
      console.error('Failed to import DOM/CSS:', e)
      toast.error(notificationMessages.get().importDOMCSSFailed({ error: errorDetail(e) }))
      throw e
    } finally {
      if (succeeded) load.complete()
    }
  }

  async function openDOMFile(file: File, options: DOMImportOptions = {}) {
    const load =
      options.preparation ?? preparationController.begin({ kind: 'dom-import', subject: file.name })
    const ownsLoad = options.preparation === undefined
    let succeeded = false
    try {
      const html = await file.text()
      await applyDOMText(
        html,
        {
          cssText: options.cssText,
          documentName: documentNameFor(file),
          // A page opened, from its link or a file, lands on its first screen as a visitor does.
          frameTop: true
        },
        load
      )
      setDocumentSource(file.name, 'html', options.handle, options.path)
      succeeded = true
    } catch (e) {
      if (load.signal.aborted || !ownsLoad) throw e
      failDOMLoad(load, e, 'open')
      console.error('Failed to open DOM/CSS file:', e)
      toast.error(notificationMessages.get().openDOMCSSFailed({ error: errorDetail(e) }))
    } finally {
      if (ownsLoad && succeeded) load.complete()
    }
  }

  return { openDOMFile, importDOMText }
}
