import { BUILTIN_IO_FORMATS, IORegistry } from '@kalka/core/io'
import { computeAllLayouts } from '@kalka/core/layout'

import { keepKalkaPicture } from '@/app/document/io/home-picture'
import type { DocumentSourceIdentity } from '@/app/document/io/place'
import {
  abandonDocumentPreview,
  forgetOfferedPreview,
  settleDocumentPreview,
  showOfferedPreview
} from '@/app/document/preview'
import type { EditorPreparationHandle } from '@/app/editor/preparation/controller'
import type { EditorPreparationKind } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import { createDeferred } from '@/app/runtime/deferred'

import { sessionToOpenIn } from '../start'
import { getTabForStore, getTabsSnapshot, showTab } from '../strip'
import { followFigCover, keepFigCover } from './cover'
import { findTabByFileIdentity } from './identity'
import { addPendingFile, decideInTurn, findPendingFile } from './pending'
import { dropFailedSession, FIG_ON_CANVAS, readFig, showDocument } from './show'

const formats = new IORegistry(BUILTIN_IO_FORMATS)

/** A file to open and what is known of where it lies. */
interface FileToOpen {
  file: File
  handle?: FileSystemFileHandle
  path?: string
}

type OpenFile = (
  store: EditorStore,
  source: FileToOpen,
  load: EditorPreparationHandle
) => Promise<void>

/** What the browser needs to paint the loader before a long decode takes the thread. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

function settlePreview(store: EditorStore, path: string | undefined): void {
  settleDocumentPreview(store, path).catch((error: unknown) => {
    console.warn('[Document preview] Could not keep the first view', error)
  })
}

const openFig: OpenFile = async (store, { file, handle, path }, load) => {
  await nextFrame()
  load.update({ phase: 'reading', detail: file.name })
  load.update({ phase: 'decoding', detail: file.name })
  await showDocument(store, await readFig(file, load.signal), {
    ...FIG_ON_CANVAS,
    load,
    bindSource() {
      store.setDocumentSource({ fileName: file.name, format: 'fig', handle, path })
      if (path) followFigCover(path, store)
    }
  })
  if (path) keepFigCover(path, store)
  settlePreview(store, path)
}

const openOtherFormat: OpenFile = async (store, { file, handle, path }, load) => {
  await nextFrame()
  load.update({ phase: 'reading', detail: file.name })
  const { graph, sourceFormat } = await formats.readDocument({
    name: file.name,
    mimeType: file.type || undefined,
    data: new Uint8Array(await file.arrayBuffer())
  })
  const firstPage = graph.getPages().at(0)
  if (firstPage) computeAllLayouts(graph, firstPage.id)
  await showDocument(store, graph, {
    load,
    bindSource: () =>
      store.setDocumentSource({ fileName: file.name, format: sourceFormat, handle, path })
  })
  if (path && sourceFormat === 'kalka') keepKalkaPicture(path, store)
  settlePreview(store, path)
}

/** How each kind of file opens, by the end of its name; the first that fits is used. */
const OPENERS: { name: RegExp; kind: EditorPreparationKind; open: OpenFile }[] = [
  {
    // An exported Claude Design project, which opens as a new document rather than in place.
    name: /\.zip$/i,
    kind: 'claude-design-import',
    open: (store, { file }, load) => store.openClaudeDesign(file, file.name, load)
  },
  {
    name: /\.(?:html?|xhtml)$/i,
    kind: 'dom-import',
    open: (store, { file, handle, path }, load) =>
      store.openDOMFile(file, { handle, path, preparation: load })
  },
  { name: /\.fig$/i, kind: 'document-open', open: openFig },
  { name: /$/, kind: 'document-open', open: openOtherFormat }
]

/** A file that already has a tab: open in it, or on its way, when `opened` tells how it ends. */
interface OpenedFile {
  opened?: Promise<undefined>
}

/** Shows the tab the file is already open in, or being opened in; null when there is none. */
async function showOpenedFile(identity: DocumentSourceIdentity): Promise<OpenedFile | null> {
  const pending = await findPendingFile(identity)
  if (pending) {
    const tab = getTabForStore(pending.store)
    if (tab) showTab(tab)
    return { opened: pending.opened }
  }
  const tab = await findTabByFileIdentity(getTabsSnapshot(), identity)
  if (!tab) return null
  showTab(tab)
  if (identity.path && /\.fig$/i.test(identity.path)) {
    followFigCover(identity.path, tab.store)
    keepFigCover(identity.path, tab.store)
  }
  return {}
}

/** Claims a session for the file, listed as pending before the next request is looked at. */
function claimSession(file: File, identity: DocumentSourceIdentity, kind: EditorPreparationKind) {
  const session = sessionToOpenIn()
  const { store } = session
  store.state.documentName = file.name.replace(/\.[^.]+$/, '')
  const load = store.preparationController.begin({ kind, subject: file.name })
  const { promise: opened, resolve, reject } = createDeferred<undefined>()
  // Nobody may be waiting for it, and the failure is thrown to the one who opened the file.
  opened.catch(() => undefined)
  const forget = addPendingFile({ identity, store, opened })
  return { session, load, resolve, reject, forget }
}

/** Opens the file in a tab, or shows the tab that has it. Settles once the document is in view. */
export async function openFileInNewTab(
  file: File,
  handle?: FileSystemFileHandle,
  path?: string
): Promise<void> {
  const identity = { handle: handle ?? null, path: path ?? null }
  const opener = OPENERS.find(({ name }) => name.test(file.name)) ?? OPENERS[OPENERS.length - 1]
  const decision = await decideInTurn(
    async () =>
      (await showOpenedFile(identity)) ?? { claim: claimSession(file, identity, opener.kind) }
  )
  if (!('claim' in decision)) {
    await decision.opened
    return
  }

  const { claim } = decision
  const { session, load } = claim
  const { store } = session
  void showOfferedPreview(store, path)
  try {
    await opener.open(store, { file, handle, path }, load)
    claim.resolve(undefined)
    load.complete()
  } catch (error) {
    abandonDocumentPreview(store, path)
    load.fail('decode-failed')
    claim.reject(error)
    await dropFailedSession(session)
    throw error
  } finally {
    forgetOfferedPreview(path)
    claim.forget()
  }
}
