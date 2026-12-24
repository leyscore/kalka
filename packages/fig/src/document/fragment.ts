import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { isUnsupportedFigFragmentType } from '../node-classification'
import type { AssemblyState, DocumentAssemblyOptions } from './assembly'
import { materializeDocument } from './materialize'

/** Where layers are put that come without a parent of their own. */
const FIRST_POSITION = '!'

export interface FragmentOptions {
  /**
   * What to do with an instance whose component was not copied with it: refuse the fragment, or
   * paste as a frame one that holds nothing and changes nothing.
   */
  missingComponent?: 'error' | 'detach-empty'
}

export interface FragmentMaterializationOptions extends FragmentOptions {
  images?: DocumentAssemblyOptions['images']
}

/** Copied layers as a document of their own. */
export interface MaterializedFigFragment extends AssemblyState {
  /** The layers to paste. */
  rootIds: string[]
  /** The hidden pages of the components and styles that came with them. */
  dependencyPageIds: string[]
}

/** Builds the layers copied from a `.fig` document, which come without most of it. */
export function materializeFigFragment(
  source: readonly NodeChange[],
  blobs: Uint8Array[] = [],
  { images, ...options }: FragmentMaterializationOptions = {}
): MaterializedFigFragment {
  const changes = normalizeFigFragment(source, options)
  const document = materializeDocument(changes, blobs, { derivedBounds: true, images })
  const pagesWhere = (isInternal: boolean) =>
    changes
      .filter((page) => page.type === 'CANVAS' && Boolean(page.internalOnly) === isInternal)
      .flatMap((page) => (page.guid && document.sources.get(guidToString(page.guid))) ?? [])
  const rootIds = pagesWhere(false).flatMap((page) =>
    document.graph.getChildren(page).map((layer) => layer.id)
  )
  return { ...document, rootIds, dependencyPageIds: pagesWhere(true) }
}

/** The GUIDs a fragment has and names, so records added to it take none of them. */
class FragmentGuids {
  readonly records = new Set<string>()
  readonly parents = new Set<string>()
  private readonly components = new Set<string>()
  private nextLocalId = 0

  constructor(changes: readonly NodeChange[]) {
    for (const { guid, parentIndex, symbolData } of changes) {
      if (!guid) throw new Error('Clipboard fragment node has no GUID')
      const id = guidToString(guid)
      if (this.records.has(id)) throw new Error(`Duplicate fragment source ${id}`)
      this.records.add(id)
      if (parentIndex) this.parents.add(guidToString(parentIndex.guid))
      if (symbolData?.symbolID) this.components.add(guidToString(symbolData.symbolID))
    }
  }

  unused(): GUID {
    for (;;) {
      const guid = { sessionID: 0, localID: this.nextLocalId++ }
      const id = guidToString(guid)
      if (![this.records, this.parents, this.components].some((ids) => ids.has(id))) return guid
    }
  }
}

/** Whether an instance is only its box: it holds no layers and says nothing of its component's. */
function isEmptyInstance(instance: NodeChange, guids: FragmentGuids): boolean {
  const { guid, symbolData, componentPropAssignments, derivedSymbolData } = instance
  if (!guid || guids.parents.has(guidToString(guid))) return false
  if (componentPropAssignments !== undefined || derivedSymbolData) return false
  return Object.keys(symbolData ?? {}).every((field) => field === 'symbolID')
}

/** The instance as it can be built: itself, or a frame when its component is not there. */
function withComponent(
  instance: NodeChange,
  guids: FragmentGuids,
  { missingComponent }: FragmentOptions
): NodeChange {
  const { symbolData, ...layer } = instance
  if (!symbolData) return instance
  const component = guidToString(symbolData.symbolID)
  if (guids.records.has(component)) return instance
  if (missingComponent !== 'detach-empty' || !isEmptyInstance(instance, guids))
    throw new Error(`Missing fragment component ${component}`)
  return { ...layer, type: 'FRAME' }
}

/**
 * Copied records as a whole document has them: one document, the pages in it, and every other
 * layer in a page. Layers without a parent go on a page added for them, named Clipboard.
 */
export function normalizeFigFragment(
  source: readonly NodeChange[],
  options: FragmentOptions = {}
): NodeChange[] {
  const changes = source.filter(({ type }) => !isUnsupportedFigFragmentType(type))
  const guids = new FragmentGuids(changes)
  const documents = changes.filter(({ type }) => type === 'DOCUMENT')
  if (documents.length > 1) throw new Error('Multiple fragment documents')
  const document: NodeChange = documents[0] ?? { type: 'DOCUMENT', guid: guids.unused() }
  const documentGuid = document.guid ?? guids.unused()
  const documentId = guidToString(documentGuid)

  let clipboard: GUID | undefined
  const placed = changes.map((change): NodeChange => {
    const record = structuredClone(change)
    if (record.type === 'DOCUMENT') return record
    const position = record.parentIndex?.position ?? FIRST_POSITION
    if (record.type === 'CANVAS')
      return { ...record, parentIndex: { guid: documentGuid, position } }
    const parent = record.parentIndex && guidToString(record.parentIndex.guid)
    if (!parent || parent === documentId || !guids.records.has(parent)) {
      clipboard ??= guids.unused()
      record.parentIndex = { guid: clipboard, position }
    }
    return record.type === 'INSTANCE' ? withComponent(record, guids, options) : record
  })
  if (documents.length === 0) placed.unshift(document)
  if (clipboard) {
    const parentIndex = { guid: documentGuid, position: FIRST_POSITION }
    placed.push({ type: 'CANVAS', guid: clipboard, name: 'Clipboard', parentIndex })
  }
  return placed
}
