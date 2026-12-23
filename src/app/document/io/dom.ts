import { importWritten } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

import { assertLoaded, carryOutLoad, type LoadReport } from '@/app/document/io/load'
import { placeInEditor, type DocumentSource, type OpeningEditor } from '@/app/document/io/open'
import { nextFrame } from '@/app/document/io/viewport'
import { pageFontFaces } from '@/app/document/io/web/fonts'
import type { EditorPreparationHandle } from '@/app/editor/preparation/controller'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/** Pasted pages lay out at the desktop artboard width, as their authors mostly designed them. */
const DESKTOP_WIDTH = 1440

export interface ImportPageOptions {
  cssText?: string
  documentName?: string
  /** The window width the page is laid out at; a desktop width when left out. */
  viewportWidth?: number
  /** Opens on the page's first screen rather than the whole page fitted. */
  frameTop?: boolean
}

export interface OpenPageOptions
  extends Pick<ImportPageOptions, 'cssText'>, Pick<DocumentSource, 'handle' | 'path'> {
  /** The load of whoever opens the file, who then reports how it ends. */
  preparation?: EditorPreparationHandle
}

/** A document of one HTML page, which keeps its code, with the web fonts it links or carries. */
async function pageDocument(
  html: string,
  pageName: string,
  { cssText, viewportWidth = DESKTOP_WIDTH }: ImportPageOptions,
  load: EditorPreparationHandle
): Promise<SceneGraph> {
  await nextFrame()
  load.update({ phase: 'decoding', detail: pageName })
  const graph = new SceneGraph()
  const page = graph.getPages().at(0) ?? graph.addPage(pageName)
  graph.updateNode(page.id, { name: pageName })
  for (const face of await pageFontFaces(html)) graph.setProjectFont(face)
  await importWritten(graph, page.id, cssText ? `<style>\n${cssText}\n</style>\n${html}` : html, {
    pageWidth: viewportWidth,
    signal: load.signal
  })
  await nextFrame()
  return graph
}

/** Imports HTML, such as an agent's or a pasted page, over what the editor holds. */
export async function importPageText(
  into: OpeningEditor,
  html: string,
  options: ImportPageOptions = {}
): Promise<void> {
  const documentName = options.documentName ?? 'DOM Import'
  const load = into.preparationController.begin({ kind: 'dom-import', subject: documentName })
  const report: LoadReport = {
    operation: 'import',
    format: 'dom-css',
    say: (error) => notificationMessages.get().importDOMCSSFailed({ error })
  }
  const outcome = await carryOutLoad(load, report, async () => {
    const graph = await pageDocument(html, documentName, options, load)
    const source = { fileName: `${documentName}.html`, format: 'html' }
    await placeInEditor(into, { graph, documentName, source, frameTop: options.frameTop }, load)
    toast.info(notificationMessages.get().importedDOMCSS)
  })
  assertLoaded(outcome)
}

/** Opens an HTML file, on its first screen as a visitor sees it. */
export async function openPageFile(
  into: OpeningEditor,
  file: File,
  { cssText, handle, path, preparation }: OpenPageOptions = {}
): Promise<void> {
  const { name } = file
  const documentName = name.replace(/\.(?:html?|xhtml)$/i, '')
  const open = async (load: EditorPreparationHandle) => {
    const graph = await pageDocument(await file.text(), documentName, { cssText }, load)
    const source: DocumentSource = { fileName: name, format: 'html', handle, path }
    await placeInEditor(into, { graph, documentName, source, frameTop: true }, load)
  }
  if (preparation) return open(preparation)

  const load = into.preparationController.begin({ kind: 'dom-import', subject: name })
  const report: LoadReport = {
    operation: 'open',
    format: 'dom-css',
    say: (error) => notificationMessages.get().openDOMCSSFailed({ error })
  }
  const outcome = await carryOutLoad(load, report, () => open(load))
  if (outcome.status === 'stopped') throw outcome.error
}
