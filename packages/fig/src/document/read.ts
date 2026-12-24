import { once } from 'es-toolkit/function'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { readProjectFontFiles } from '@kalka/scene-graph'

import { parseFigBuffer } from '../archive'
import { createIndexedOccurrenceInterpreter } from '../instance-overrides/interpret'
import type {
  InstanceOccurrence,
  InterpretInstanceOptions
} from '../instance-overrides/occurrence/types'
import { bySavedPosition, createSourceIndex, idOf } from '../instance-overrides/source-index'
import { planComponentConstruction } from './components'
import { collectSceneDependencies, type SceneDependencyClosure } from './dependency-closure'
import { createPlainLayerReader } from './plain-layers'
import {
  isResource,
  recordsInArchive,
  recordsInMemory,
  type DocumentRecords,
  type ReadWhole
} from './records'

type Ids = ReadonlySet<string>

/**
 * The fields of a record read on opening an archive: enough to list the pages, to find records,
 * and to follow what they use. The others stay in the archive's bytes until a layer needs them.
 */
export const RECORD_HEADER_FIELDS = [
  'guid',
  'overrideKey',
  'parentIndex',
  'phase',
  'type',
  'name',
  'internalOnly',
  'styleType',
  'key',
  'version'
] as const

export interface DocumentPage {
  id: string
  name: string
  position: string | null
  internalOnly: boolean
}

function documentPages(records: readonly NodeChange[]): DocumentPage[] {
  const pages = records.filter((record) => record.type === 'CANVAS')
  return pages.toSorted(bySavedPosition).map(({ guid, name, parentIndex, internalOnly }) => {
    if (!guid) throw new Error('Page has no GUID')
    return {
      id: guidToString(guid),
      name: name ?? '',
      position: parentIndex?.position ?? null,
      internalOnly: internalOnly === true
    }
  })
}

/** What reading any part of a document needs, worked out once for the many parts a page has. */
class OpenDocument {
  readonly pages: readonly DocumentPage[]
  readonly pageIds: Ids
  readonly resources = once(() => this.records.listed.filter(isResource))
  readonly recordIds = once((): Ids => new Set(this.places().keys()))
  /** Where each record is in the file, which decides between two saved in the same position. */
  readonly places = once(() => {
    const places = new Map<string, number>()
    this.records.listed.forEach((record, place) => {
      const id = idOf(record)
      if (id !== undefined) places.set(id, place)
    })
    return places
  })
  readonly components = once(() => createIndexedOccurrenceInterpreter(this.records.components()))

  constructor(readonly records: DocumentRecords) {
    this.pages = documentPages(records.listed)
    this.pageIds = new Set(this.pages.map((page) => page.id))
  }

  checkPage(id: string): void {
    if (!this.pageIds.has(id)) throw new Error(`Unknown page ${id}`)
  }
}

/**
 * Reads some pages of a document, or some layers of one, with all they use. The records it gives
 * out are copies.
 */
class DocumentReader {
  readonly dependencyClosure: SceneDependencyClosure
  readonly pages: readonly DocumentPage[]
  readonly bindingDiagnostics: DocumentRecords['bindingDiagnostics']
  private readonly whole: ReadWhole
  private readonly layers: ReturnType<typeof createIndexedOccurrenceInterpreter>

  constructor(
    private readonly document: OpenDocument,
    pageIds?: Ids,
    layerIds?: Ids
  ) {
    const { records } = document
    this.pages = document.pages
    this.bindingDiagnostics = records.bindingDiagnostics
    this.whole = records.borrow()
    const { listed, index, textStyle } = records
    const closure = collectSceneDependencies(listed, pageIds, index, this.whole, layerIds)
    this.dependencyClosure = closure
    if (closure.missingIds.size > 0)
      throw new Error(`Missing reachable sources: ${[...closure.missingIds].join(', ')}`)

    // Every page is there, if only to say that it is empty.
    const { contentIds, ancestorIds } = closure
    const read = new Set([...document.pageIds, ...contentIds, ...ancestorIds])
    const places = [...read].flatMap((id) => document.places().get(id) ?? [])
    const scene = places
      .sort((a, b) => a - b)
      .map((place) => listed[place])
      .filter((record) => !isResource(record))
      .map(this.whole)
    this.layers = createIndexedOccurrenceInterpreter({ ...createSourceIndex(scene), textStyle })
  }

  selectPages(ids: Ids): DocumentReader {
    return new DocumentReader(this.document, ids)
  }

  /** Some of a page's own layers, as they are in the page. */
  selectLayers(pageId: string, ids: Ids): DocumentReader {
    return new DocumentReader(this.document, new Set([pageId]), ids)
  }

  /** The layers directly on a page, from back to front. */
  topLevelIds(pageId: string): string[] {
    this.document.checkPage(pageId)
    const layers = this.document.records.index.children.get(pageId) ?? []
    return layers.flatMap((layer) => (layer.type === 'VARIABLE' ? [] : (idOf(layer) ?? [])))
  }

  /** The key a record is placed by among its siblings, when the file gives it one. */
  orderKeyOf(id: string): string | null {
    return this.document.records.index.sources.get(id)?.parentIndex?.position ?? null
  }

  /** The GUIDs of the whole document's records, read here or not. */
  get recordIds(): Ids {
    return this.document.recordIds()
  }

  get sourceRecords(): NodeChange[] {
    return structuredClone(this.document.records.listed.map(this.whole))
  }

  get documentRecord(): NodeChange | undefined {
    const record = this.document.records.listed.find(({ type }) => type === 'DOCUMENT')
    return structuredClone(record && this.whole(record))
  }

  /** The records behind variables: each one, and each collection. */
  get resources(): NodeChange[] {
    return structuredClone(this.document.resources().map(this.whole))
  }

  readPage(id: string, options: InterpretInstanceOptions = {}): InstanceOccurrence {
    this.document.checkPage(id)
    const page = this.layers.page(id, options)
    // What instances put in their slots is kept on a page, and is in those instances only.
    page.children = page.children.filter(({ properties }) => properties.isSlotContent !== true)
    return page
  }

  readComponent(id: string, options: InterpretInstanceOptions = {}): InstanceOccurrence {
    return this.document.components().component(id, options)
  }

  /** The components to build before the given pages, each after those it uses. */
  planComponents(pages: readonly InstanceOccurrence[], options: InterpretInstanceOptions = {}) {
    return planComponentConstruction(
      pages,
      (id) => this.readComponent(id, options),
      this.document.records.index.sources,
      (id) => this.dependencyClosure.contentIds.has(id)
    )
  }
}

/** Reads a document from its records, all of it or some of its pages. */
export function createDocumentReader(source: readonly NodeChange[], pageIds?: Ids): DocumentReader {
  return new DocumentReader(new OpenDocument(recordsInMemory(source)), pageIds)
}

/** Reads a document from the bytes of its archive, which it holds on to. */
export function createArchiveDocumentReader(bytes: ArrayBuffer, pageIds?: Ids) {
  const archive = parseFigBuffer(bytes, { headers: { NodeChange: RECORD_HEADER_FIELDS } })
  const { nodeChanges, records: savedRecords, blobs, images } = archive
  const records = recordsInArchive(nodeChanges)
  const plainLayers = once(() =>
    savedRecords
      ? (createPlainLayerReader(nodeChanges, savedRecords, blobs, records.index) ?? null)
      : null
  )
  return {
    figKiwiVersion: archive.figKiwiVersion,
    figSchemaDeflated: archive.figSchemaDeflated,
    reader: new DocumentReader(new OpenDocument(records), pageIds),
    blobs,
    images,
    /** The fonts Kalka saved with the document. */
    fonts: readProjectFontFiles(new Map(archive.kalkaFiles)),
    /** The code of the pages written as HTML. */
    writtenPages: archive.writtenPages,
    /** The headers of all records, deleted ones too, which a save numbers new records after. */
    records: nodeChanges,
    /** Reads the layers that need no record but their own; the engine opens on first use. */
    get plainLayers() {
      return plainLayers()
    }
  }
}
