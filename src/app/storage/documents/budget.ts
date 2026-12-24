import type { LocalDocuments } from './local'
import type { DocumentRow } from './row'

/** How much of the disk stored documents may take. Names and pictures weigh next to nothing. */
export const KEPT_FILES_BUDGET = 500 * 1024 * 1024

const lastUse = (row: DocumentRow) => row.lastOpenedAt ?? row.lastSyncedAt ?? row.updatedAt

/**
 * Forgets the files used longest ago until the rest fits the budget; answers how many. Only a
 * file the workspace also has can go, and never `inUse`, so all it can cost is a download.
 */
export async function trimKeptFiles(
  documents: LocalDocuments,
  inUse: string,
  budget = KEPT_FILES_BUDGET
): Promise<number> {
  const kept = (await documents.list()).filter(({ hasFig }) => hasFig)
  const sizes = new Map<string, number>()
  for (const { id, figSize } of kept) {
    sizes.set(id, figSize ?? (await measure(documents, id)))
  }

  let excess = [...sizes.values()].reduce((total, size) => total + size, -budget)
  const spare = kept
    .filter((row) => row.syncStatus === 'synced' && !row.tombstoned && row.id !== inUse)
    .sort((a, b) => lastUse(a).localeCompare(lastUse(b)))
  let forgotten = 0
  for (const { id } of spare) {
    if (excess <= 0) break
    await documents.forgetFile(id)
    excess -= sizes.get(id) ?? 0
    forgotten++
  }
  if (forgotten > 0) console.warn(`[Storage] Forgot ${forgotten} kept document(s) to save space`)
  return forgotten
}

/** Sizes a file kept before sizes were, once. */
async function measure(documents: LocalDocuments, id: string): Promise<number> {
  const figSize = (await documents.file(id))?.byteLength ?? 0
  await documents.revise(id, () => ({ figSize }))
  return figSize
}
