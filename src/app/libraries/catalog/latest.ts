import type {
  ComponentLibraryRevision,
  LibrarySummary,
  PublishLibraryInput
} from '@kalka/core/library'

/** How a catalog lists a library, from its latest revision. */
export function summaryOf({ manifest }: ComponentLibraryRevision): LibrarySummary {
  const { libraryId, name, revisionId, publishedAt, assets } = manifest
  return { libraryId, name, latestRevisionId: revisionId, publishedAt, assetCount: assets.length }
}

/** Refuses to publish over a revision the person publishing has not seen. */
export function refuseStale(
  { previousRevisionId }: PublishLibraryInput,
  latest: LibrarySummary | null | undefined
): void {
  if ((previousRevisionId ?? null) !== (latest?.latestRevisionId ?? null))
    throw new Error('Library revision conflict: latest revision has changed')
}
