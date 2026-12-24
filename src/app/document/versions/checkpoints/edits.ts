import type { EditorStore } from '@/app/editor/active-store'

/**
 * Whether the document holds edits a version should keep. Opening, switching pages and saving
 * move the scene too, and only an edit leaves it unsaved, except while a document is opened: it
 * counts as unsaved until its layers are in and it is marked saved, and a version of it, the same
 * as its file, was written half a minute later. Fonts are fetched again under the person's edits.
 */
export function holdsEdits(store: Pick<EditorStore, 'hasUnsavedChanges' | 'state'>): boolean {
  const { preparation } = store.state
  return (preparation === null || preparation.kind === 'font-retry') && store.hasUnsavedChanges()
}
