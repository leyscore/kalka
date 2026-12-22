import {
  saveToClose,
  type ClosableDocument,
  type CloseResult,
  type DocumentsCloseChoice
} from './controller'

interface OpenDocument extends ClosableDocument {
  state: { documentName: string }
  persistRecoveryNow: () => Promise<void>
  discardRecovery: () => Promise<void>
}

export interface CloseAllPrompts<D extends OpenDocument> {
  /** Asks about one document, as closing its tab does. */
  confirm: (document: D, documentName: string) => Promise<CloseResult>
  /** Asks once when several documents have unsaved changes. */
  chooseMany: (documentNames: string[]) => Promise<DocumentsCloseChoice>
  /** Shows the document a review is about to ask for, such as by switching to its tab. */
  reveal?: (document: D) => void
}

/**
 * Approves closing every open document. One unsaved document asks as its tab would; several
 * ask once, offering Save All, Review (each in turn) and Discard All, as macOS apps do on Quit.
 */
export async function confirmAllDocuments<D extends OpenDocument>(
  getDocuments: () => D[],
  { confirm, chooseMany, reveal }: CloseAllPrompts<D>
): Promise<boolean> {
  const asked = new Set(getDocuments())
  const discarded = new Set<D>()
  /** Whether everything still open was asked about and has nothing left to lose. */
  const isSettled = () => {
    const open = getDocuments()
    return (
      open.length === asked.size &&
      open.every((each) => asked.has(each) && (discarded.has(each) || !each.hasUnsavedChanges()))
    )
  }

  const unsaved = [...asked].filter((each) => each.hasUnsavedChanges())
  const choice =
    unsaved.length > 1 ? await chooseMany(unsaved.map(({ state }) => state.documentName)) : 'review'
  if (choice === 'cancel') return false
  if (choice === 'discard-all') for (const each of unsaved) discarded.add(each)
  if (choice === 'save-all')
    for (const each of unsaved) if (!(await saveToClose(each))) return false

  // Edited while the others were asked about, a document is asked about too.
  for (const each of asked) {
    if (discarded.has(each) || !each.hasUnsavedChanges()) continue
    reveal?.(each)
    const result = await confirm(each, each.state.documentName)
    if (result === 'cancel') return false
    if (result === 'discard') discarded.add(each)
  }

  if (!isSettled()) return false
  for (const each of asked)
    await (discarded.has(each) ? each.discardRecovery() : each.persistRecoveryNow())
  return isSettled()
}
