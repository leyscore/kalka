import type { AutomationDocumentSummary } from '@kalka/core/rpc'
import { tokensFingerprint } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { getTabById, getTabForStore, getTabsSnapshot } from '@/app/tabs'

export type UnknownRecord = Record<string, unknown>

export const isUnknownRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A document as a client is told of it: its tab, its name and, once saved, its file. */
interface NamedDocument {
  documentId: string
  documentName: string
  path?: string
}

/** The document and page a command works on. */
export interface AutomationTarget extends NamedDocument {
  store: EditorStore
  pageId: string
  pageName: string
}

/** What every answer says of its target, and a fingerprint of the document's tokens then. */
type AnsweredTarget = Omit<AutomationTarget, 'store'> & { tokensHash: string }

type Tab = NonNullable<ReturnType<typeof getTabById>>

function named({ id, store }: Tab): NamedDocument {
  const path = store.getDocumentFilePath()
  return { documentId: id, documentName: store.state.documentName, ...(path && { path }) }
}

/** A command's answer with the document and page it ran on, whose state it describes. */
export function answerFrom({ store, ...target }: AutomationTarget, result: unknown) {
  const described: AnsweredTarget = { ...target, tokensHash: tokensFingerprint(store.graph) }
  return { ok: true, result, target: described }
}

/** Every open document, with its pages. */
export function listAutomationDocuments(activeStore: EditorStore): AutomationDocumentSummary[] {
  const front = getTabForStore(activeStore)
  return getTabsSnapshot().map((tab) => {
    const { graph, state } = tab.store
    const { documentId, documentName, ...file } = named(tab)
    const { currentPageId } = state
    return {
      id: documentId,
      name: documentName,
      ...file,
      active: documentId === front?.id,
      unsaved: tab.store.hasUnsavedChanges(),
      current_page_id: currentPageId,
      current_page_name: graph.getNode(currentPageId)?.name ?? '',
      pages: graph.getPages().map(({ id, name }) => ({ id, name }))
    }
  })
}

/** The id a client gave for `field`; an empty or odd one counts as none. */
const idIn = (args: UnknownRecord, field: string) => {
  const id = args[field]
  return typeof id === 'string' && id ? id : null
}

/** The document and page `args` name; the document in front, and the page it shows, by default. */
export function resolveAutomationTarget(
  activeStore: EditorStore,
  args: UnknownRecord = {}
): AutomationTarget {
  const documentId = idIn(args, 'document_id')
  const tab = documentId ? getTabById(documentId) : getTabForStore(activeStore)
  if (!tab) {
    throw new Error(documentId ? `Document "${documentId}" not found` : 'No active Kalka document')
  }
  const { store } = tab
  const pageId = idIn(args, 'page_id') ?? store.state.currentPageId
  const page = store.graph.getNode(pageId)
  if (page?.type === 'CANVAS') return { store, ...named(tab), pageId, pageName: page.name }
  throw new Error(`Page "${pageId}" not found in document "${tab.id}"`)
}
