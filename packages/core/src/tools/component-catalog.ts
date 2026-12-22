import type { Vector } from '@kalka/scene-graph/primitives'

import type { LibraryAssetDescriptor, LibrarySummary } from '#core/library'

/** A component a library publishes, and which revision of the library it comes from. */
export interface ComponentCatalogLibraryAsset {
  /** Higher ones are listed first. */
  priority: number
  /** Whether the document may use the library. */
  enabled: boolean
  libraryId: string
  revisionId: string
  libraryName: string
  asset: LibraryAssetDescriptor
}

/** Which component to insert, and where; the revision in use, on the page, when not said. */
export interface ComponentCatalogInsertInput extends Partial<Vector> {
  assetKey: string
  libraryId: string
  revisionId?: string
  variantValues?: Record<string, string>
  parentId?: string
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
