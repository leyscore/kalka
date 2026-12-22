/** What the person answers for a document with unsaved changes. */
export type CloseChoice = 'save' | 'discard' | 'cancel'

/** How a document may close: with nothing left to save, dropping its edits, or not at all. */
export type CloseResult = 'saved' | 'discard' | 'cancel'

/** What they answer when several documents have unsaved changes at once, as on Quit. */
export type DocumentsCloseChoice = 'save-all' | 'review' | 'discard-all' | 'cancel'

export interface ClosableDocument {
  hasUnsavedChanges: () => boolean
  saveFigFile: () => Promise<boolean>
}

/**
 * Saves a document that is about to close. False keeps it open: the person cancelled the Save
 * dialog, or edited the document while it was written.
 */
export async function saveToClose(document: ClosableDocument): Promise<boolean> {
  return (await document.saveFigFile()) && !document.hasUnsavedChanges()
}

/** Settles a document's unsaved changes, asking what to do with them when it has some. */
export async function confirmDocumentClose(
  document: ClosableDocument,
  ask: () => Promise<CloseChoice>
): Promise<CloseResult> {
  if (!document.hasUnsavedChanges()) return 'saved'
  const answer = await ask()
  if (answer !== 'save') return answer
  return (await saveToClose(document)) ? 'saved' : 'cancel'
}
