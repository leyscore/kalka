import type { LibraryAssetDescriptor, LibrarySummary } from '#core/library'

/** A component a library publishes, and which revision of the library it comes from. */
export interface ComponentCatalogLibraryAsset {
  asset: LibraryAssetDescriptor
  libraryId: string
  libraryName: string
  revisionId: string
  /** Whether the document may use the library. */
  enabled: boolean
  /** Higher ones are listed first. */
  priority: number
}

export interface ComponentCatalogInsertInput {
  libraryId: string
  assetKey: string
  revisionId?: string
  parentId?: string
  variantValues?: Record<string, string>
  x?: number
  y?: number
}

interface ComponentFilter {
  /** Part of the component's name. */
  name?: string
  libraryId?: string
  enabledOnly?: boolean
}

/** The component libraries of a document, as the host keeps them. */
export interface ComponentCatalog {
  listLibraries: () => Promise<LibrarySummary[]>
  listComponents: (filter: ComponentFilter) => Promise<ComponentCatalogLibraryAsset[]>
  insertComponent: (
    input: ComponentCatalogInsertInput
  ) => Promise<{ id: string; componentId: string }>
}

/** By document graph, and gone with it. */
const byOwner = new WeakMap<object, ComponentCatalog>()

export const getComponentCatalog = (owner: object): ComponentCatalog | undefined =>
  byOwner.get(owner)

/** Gives a document its libraries; the returned function takes them back, unless replaced since. */
export function registerComponentCatalog(owner: object, catalog: ComponentCatalog): () => void {
  byOwner.set(owner, catalog)
  return () => {
    if (byOwner.get(owner) === catalog) byOwner.delete(owner)
  }
}
