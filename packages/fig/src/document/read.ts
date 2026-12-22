import { mayHoldAssetReferences } from '@kalka/kiwi/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { deduplicateNodeChangePluginData } from '@kalka/kiwi/fig/parse'
import { decodeWhole } from '@kalka/kiwi/schema-runtime'
import { readProjectFontFiles } from '@kalka/scene-graph'

import { parseFigBuffer } from '../archive'
import { createIndexedOccurrenceInterpreter } from '../instance-overrides/interpret'
import type { InterpretInstanceOptions } from '../instance-overrides/occurrence/types'
import {
  bySavedPosition,
  createSourceIndex,
  parentIdOf,
  type SourceIndex
} from '../instance-overrides/source-index'
import { symbolOverridesOf } from '../instance-overrides/types'
import {
  assetIdsByKey,
  createTextStyleLookup,
  type TextStyleLookup
} from '../node-change/style/lookup'
import { applyStyleRefsToRecord } from '../node-change/style/refs'
import {
  createBindingNormalizer,
  resolveDocumentBindingReferences,
  type BindingReferenceDiagnostic
} from './bindings/references'
import { planComponentConstruction } from './components'
import { DecodedMap } from './decoded-map'
import { collectSceneDependencies } from './dependency-closure'
import { createPlainLayerReader, type PlainLayerReader } from './plain-layers'
import { inheritComponentPropertyDefinitions, inheritFromAncestors } from './property-inheritance'

/** Indexed source document. Resources remain separate from scene occurrences. */
export function createDocumentReader(source: readonly NodeChange[], pageIds?: ReadonlySet<string>) {
  return createScopedReader(wholeRecords(source), pageIds)
}

/**
 * The fields a record keeps when an archive is read: what indexing, the dependency closure's
 * walk, page listing, and resource lookup read. Every other field stays in the archive's bytes
 * until something needs the whole record, which most records of a design kit never are.
 */
export const RECORD_HEADER_FIELDS = [
  'guid',
  'parentIndex',
  'type',
  'phase',
  'name',
  'internalOnly',
  'key',
  'version',
  'styleType',
  'overrideKey'
] as const

/** Parse into exclusively owned records; callers never receive the mutable source index. */
export function createArchiveDocumentReader(bytes: ArrayBuffer, pageIds?: ReadonlySet<string>) {
  const parsed = parseFigBuffer(bytes, undefined, { NodeChange: RECORD_HEADER_FIELDS })
  const records = archiveRecords(parsed.nodeChanges)
  let plainLayers: PlainLayerReader | null | undefined
  return {
    figKiwiVersion: parsed.figKiwiVersion,
    figSchemaDeflated: parsed.figSchemaDeflated,
    reader: createScopedReader(records, pageIds),
    blobs: parsed.blobs,
    images: parsed.images,
    /** The fonts the document carries, which Kalka keeps under `kalka/fonts/`. */
    fonts: readProjectFontFiles(new Map(parsed.kalkaFiles)),
    /** Reads layers that need only their own record, opened when first asked for. */
    get plainLayers(): PlainLayerReader | null {
      plainLayers ??=
        (parsed.records &&
          createPlainLayerReader(
            parsed.nodeChanges,
            parsed.records,
            parsed.blobs,
            records.index
          )) ??
        null
      return plainLayers
    },
    /** The archive's record headers, which carry the identities patching numbers from. */
    records: parsed.nodeChanges
  }
}

/** Whole records, prepared, by the record or header that stands for them. */
type WholeRecord = (record: NodeChange) => NodeChange

/**
 * What a reader reads records through: every live record, whole or as a header, one index
 * over them, and the whole records behind them, prepared as a document read whole prepares
 * every record.
 */
interface ReaderRecords {
  records: readonly NodeChange[]
  /** Serves the dependency closure, component planning, and pages. */
  index: SourceIndex
  bindingDiagnostics: BindingReferenceDiagnostic[]
  /** Whole records for one read of pages, each decoded at most once while it is held. */
  scope(): WholeRecord
  /** Whole records kept for the document: components the interpreter reads, and styles. */
  shared: WholeRecord
  /** Indexes whole records, for the interpreter that reads components on demand. */
  interpreterIndex(): SourceIndex
  readonly textStyle: TextStyleLookup
}

function isResource(record: NodeChange): boolean {
  return record.type === 'VARIABLE' || record.type === 'VARIABLE_SET'
}

/** Records decoded whole up front, as clipboard fragments and in-memory documents are. */
function wholeRecords(source: readonly NodeChange[]): ReaderRecords {
  const bindingDiagnostics: BindingReferenceDiagnostic[] = []
  const records = resolveDocumentBindingReferences(
    source.filter((node) => node.phase !== 'REMOVED'),
    (diagnostic) => bindingDiagnostics.push(diagnostic)
  )
  const index = createSourceIndex(records)
  inheritComponentPropertyDefinitions(records, index.sources)
  const assets = assetIdsByKey(records)
  const resolveStyles = (node: NodeChange): void => {
    applyStyleRefsToRecord(index.sources, node, assets)
    for (const override of symbolOverridesOf(node)) resolveStyles(override as NodeChange)
  }
  for (const node of records) resolveStyles(node)
  const same: WholeRecord = (record) => record
  const textStyle = createTextStyleLookup(index.sources, assets)
  return {
    records,
    index,
    bindingDiagnostics,
    scope: () => same,
    shared: same,
    interpreterIndex: () => ({
      ...createSourceIndex(records.filter((record) => !isResource(record))),
      textStyle
    }),
    textStyle
  }
}

/**
 * A header's whole record, read again from the archive bytes, its plugin data deduplicated. A
 * header that lost those bytes, as a copy does, holds only its header fields, so it fails here
 * rather than read as a record without its contents.
 */
function decodeRecord(header: NodeChange): NodeChange {
  const record = decodeWhole(header) as NodeChange | undefined
  if (!record) throw new Error('Record header has no archive bytes to read it whole')
  deduplicateNodeChangePluginData([record])
  return record
}

/**
 * Records kept as headers, each decoded whole when a read needs it. Opening checks every
 * record's bindings, as a document read whole does, and keeps none of what it decodes; a whole
 * record is then prepared as that read prepares it: bindings resolved, property definitions
 * inherited from its ancestors, and style references applied.
 */
function archiveRecords(headers: readonly NodeChange[]): ReaderRecords {
  const records = headers.filter((node) => node.phase !== 'REMOVED')
  const index = createSourceIndex(records)
  const normalize = createBindingNormalizer(records)
  const assets = assetIdsByKey(records)
  const bindingDiagnostics: BindingReferenceDiagnostic[] = []
  // Only a reference to a library asset can name nothing, so a record the engine found none in
  // has nothing to report and is not decoded to look.
  for (const header of records)
    if (mayHoldAssetReferences(header))
      normalize(decodeRecord(header), (diagnostic) => bindingDiagnostics.push(diagnostic))

  const kept = new Map<NodeChange, NodeChange>()
  /** Styles resolve against style records kept whole; other records only need their header. */
  const styles = new DecodedMap(index.sources, (header) =>
    header.styleType ? shared(header) : header
  )
  /** Records whose preparation is running: preparing an ancestor reaches them only in a cycle. */
  const preparing = new Set<NodeChange>()
  const prepare = (header: NodeChange, whole: WholeRecord): NodeChange => {
    if (preparing.has(header)) throw new Error('Cyclic component-property ancestry')
    preparing.add(header)
    try {
      const record = decodeRecord(header)
      normalize(record)
      const ancestors: NodeChange[] = []
      for (
        let parent = index.sources.get(parentIdOf(header) ?? '');
        parent;
        parent = index.sources.get(parentIdOf(parent) ?? '')
      )
        ancestors.push(whole(parent))
      inheritFromAncestors(record, ancestors)
      const resolveStyles = (node: NodeChange): void => {
        applyStyleRefsToRecord(styles, node, assets)
        for (const override of symbolOverridesOf(node)) resolveStyles(override as NodeChange)
      }
      resolveStyles(record)
      return record
    } finally {
      preparing.delete(header)
    }
  }
  const shared: WholeRecord = (header) => {
    let record = kept.get(header)
    if (!record) {
      record = prepare(header, shared)
      kept.set(header, record)
    }
    return record
  }
  const textStyle = createTextStyleLookup(styles, assets)
  const interpreterIndex = (): SourceIndex => {
    const { sources, children } = createSourceIndex(records.filter((record) => !isResource(record)))
    const lists = new WeakMap<readonly NodeChange[], NodeChange[]>()
    return {
      textStyle,
      sources: new DecodedMap(sources, shared),
      children: new DecodedMap(children, (list) => {
        let whole = lists.get(list)
        if (!whole) {
          whole = list.map(shared)
          lists.set(list, whole)
        }
        return whole
      })
    }
  }
  return {
    records,
    index,
    bindingDiagnostics,
    scope: () => {
      const decoded = new Map<NodeChange, NodeChange>()
      const whole: WholeRecord = (header) => {
        const record = kept.get(header) ?? decoded.get(header)
        if (record) return record
        const prepared = prepare(header, whole)
        decoded.set(header, prepared)
        return prepared
      }
      return whole
    },
    shared,
    interpreterIndex,
    textStyle
  }
}

/**
 * Everything a scoped reader needs that does not depend on which pages are selected. Only
 * the page's own subset varies, so the whole-document work happens once per document.
 */
interface SharedReaderState {
  records: ReaderRecords
  sourceInterpreter: ReturnType<typeof createIndexedOccurrenceInterpreter>
  /** Each record's GUID as a string, by its position in `records.records`. */
  ids: ReadonlyArray<string | undefined>
  /** The positions in `records.records` of the records with each GUID: more than one repeats it. */
  positionsOf: ReadonlyMap<string, readonly number[]>
  /** The positions of the pages' records, which every scope reads. */
  pagePositions: readonly number[]
  resources: readonly NodeChange[]
  pages: ReadonlyArray<{ id: string; name: string; position: string | null; internalOnly: boolean }>
  recordIds: ReadonlySet<string>
}

function listPages(changes: readonly NodeChange[]): SharedReaderState['pages'] {
  return changes
    .filter((change) => change.type === 'CANVAS')
    .toSorted(bySavedPosition)
    .map((page) => {
      if (!page.guid) throw new Error('Page has no GUID')
      return {
        id: guidToString(page.guid),
        name: page.name ?? '',
        position: page.parentIndex?.position ?? null,
        internalOnly: page.internalOnly === true
      }
    })
}

/**
 * What every scope of a document shares, worked out once: a page loaded a few layers at a time
 * reads many scopes, and each should cost what it selects rather than the whole document.
 */
function createSharedReaderState(records: ReaderRecords): SharedReaderState {
  let sourceInterpreter: SharedReaderState['sourceInterpreter'] | undefined
  let ids: SharedReaderState['ids'] | undefined
  let positionsOf: SharedReaderState['positionsOf'] | undefined
  let pagePositions: SharedReaderState['pagePositions'] | undefined
  let resources: SharedReaderState['resources'] | undefined
  let pages: SharedReaderState['pages'] | undefined
  let recordIds: SharedReaderState['recordIds'] | undefined
  const changes = records.records
  return {
    records,
    get sourceInterpreter() {
      sourceInterpreter ??= createIndexedOccurrenceInterpreter(records.interpreterIndex())
      return sourceInterpreter
    },
    get ids() {
      ids ??= changes.map((change) => change.guid && guidToString(change.guid))
      return ids
    },
    get positionsOf() {
      if (!positionsOf) {
        const positions = new Map<string, number[]>()
        this.ids.forEach((id, position) => {
          if (id === undefined) return
          const list = positions.get(id)
          if (list) list.push(position)
          else positions.set(id, [position])
        })
        positionsOf = positions
      }
      return positionsOf
    },
    get pagePositions() {
      pagePositions ??= changes.flatMap((change, position) =>
        change.type === 'CANVAS' ? [position] : []
      )
      return pagePositions
    },
    get resources() {
      resources ??= changes.filter(isResource)
      return resources
    },
    get pages() {
      pages ??= listPages(changes)
      return pages
    },
    /** Every live record's GUID, on every page, read or not. */
    get recordIds() {
      recordIds ??= new Set(this.ids.flatMap((id) => id ?? []))
      return recordIds
    }
  }
}

function createScopedReader(
  source: ReaderRecords | SharedReaderState,
  pageIds: ReadonlySet<string> | undefined,
  rootIds?: ReadonlySet<string>
) {
  const shared = 'sourceInterpreter' in source ? source : createSharedReaderState(source)
  const { records, index, bindingDiagnostics } = shared.records
  const changes = records
  const whole = shared.records.scope()
  const { resources, pages } = shared
  const closure = collectSceneDependencies(changes, pageIds, index, whole, rootIds)
  // Deleted components are interpreted per instance; broken hierarchy is not recoverable.
  if (closure.missingIds.size)
    throw new Error(`Missing reachable sources: ${[...closure.missingIds].join(', ')}`)
  // The scope's records in file order, found by their ids rather than by walking every record.
  const selected = new Set(shared.pagePositions)
  for (const ids of [closure.contentIds, closure.ancestorIds])
    for (const id of ids) {
      for (const position of shared.positionsOf.get(id) ?? [])
        if (!isResource(changes[position])) selected.add(position)
    }
  const sceneChanges = [...selected]
    .sort((left, right) => left - right)
    .map((position) => whole(changes[position]))
  const sourceInterpreter = shared.sourceInterpreter
  const interpreter = createIndexedOccurrenceInterpreter({
    ...createSourceIndex(sceneChanges),
    textStyle: shared.records.textStyle
  })
  const knownPageIds = new Set(pages.map((page) => page.id))
  return {
    selectPages(ids: ReadonlySet<string>) {
      return createScopedReader(shared, ids)
    },
    /** Some top-level layers of one page, with what they need, as the page would read them. */
    selectLayers(pageId: string, ids: ReadonlySet<string>) {
      return createScopedReader(shared, new Set([pageId]), ids)
    },
    /** A page's top-level layers in the order the file saved them, slot content left out. */
    topLevelIds(pageId: string): string[] {
      if (!knownPageIds.has(pageId)) throw new Error(`Unknown page ${pageId}`)
      return (index.children.get(pageId) ?? [])
        .filter((child) => child.phase !== 'REMOVED' && child.type !== 'VARIABLE')
        .toSorted(bySavedPosition)
        .flatMap((child) => (child.guid ? [guidToString(child.guid)] : []))
    },
    get sourceRecords() {
      return structuredClone(changes.map(whole))
    },
    /** Where a record sits among its siblings in the file, if it says so. */
    orderKeyOf(id: string): string | null {
      return index.sources.get(id)?.parentIndex?.position ?? null
    },
    /** Every live record's GUID, on every page, read or not. */
    get recordIds(): ReadonlySet<string> {
      return shared.recordIds
    },
    get documentRecord() {
      const document = changes.find((change) => change.type === 'DOCUMENT')
      return structuredClone(document && whole(document))
    },
    dependencyClosure: closure,
    pages,
    get resources() {
      return structuredClone(resources.map(whole))
    },
    bindingDiagnostics,
    readPage(id: string, options: InterpretInstanceOptions = {}) {
      if (!knownPageIds.has(id)) throw new Error(`Unknown page ${id}`)
      const page = interpreter.page(id, options)
      // A slot content frame is read through the instance assigning it, never as a layer.
      page.children = page.children.filter((child) => child.properties.isSlotContent !== true)
      return page
    },
    planComponents(
      roots: readonly ReturnType<typeof interpreter.page>[],
      options: InterpretInstanceOptions = {}
    ) {
      return planComponentConstruction(
        roots,
        (id) => sourceInterpreter.component(id, options),
        index.sources,
        (id) => closure.contentIds.has(id)
      )
    },
    readComponent: sourceInterpreter.component
  }
}
