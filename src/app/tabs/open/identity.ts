import type { DocumentSourceIdentity } from '@/app/document/io/types'

/** Anything open on a file: a tab, by the session that knows where its document came from. */
interface OpenedFile {
  store: { getSourceIdentity(): DocumentSourceIdentity }
}

/** Whether a document can be told apart from another of the same name. */
export function hasFileIdentity({ path, handle }: DocumentSourceIdentity): boolean {
  return path ? true : handle !== null
}

/** The same path, or two handles the browser says lead to one file. A name proves nothing. */
export async function fileIdentitiesMatch(
  a: DocumentSourceIdentity,
  b: DocumentSourceIdentity
): Promise<boolean> {
  if (a.path && a.path === b.path) return true
  if (!a.handle || !b.handle) return false
  // A handle whose file is gone cannot be compared, so it matches nothing.
  return a.handle === b.handle || a.handle.isSameEntry(b.handle).catch(() => false)
}

/**
 * The first tab open on the file. The tabs are compared together, since each handle asks the
 * browser; one saved elsewhere meanwhile is no longer that file's.
 */
export async function findTabByFileIdentity<T extends OpenedFile>(
  tabs: readonly T[],
  wanted: DocumentSourceIdentity
): Promise<T | null> {
  if (!hasFileIdentity(wanted)) return null
  const compared = await Promise.all(
    tabs.map(async (tab) => {
      const identity = tab.store.getSourceIdentity()
      return { tab, identity, same: await fileIdentitiesMatch(identity, wanted) }
    })
  )
  const found = compared.find(
    ({ tab, identity, same }) => same && tab.store.getSourceIdentity() === identity
  )
  return found?.tab ?? null
}
