import { partition } from 'es-toolkit/array'

import type { FigLayers } from '@kalka/engine'
import type { PackedLayers, SceneGraph } from '@kalka/scene-graph'

import { figArchiveRecordInfo, type FigArchiveRecordInfo } from '../record-patch'
import { restoreWrittenPage } from '../written-pages'
import {
  checkpointAssembly,
  resumeAssembly,
  startAssembly,
  type AssemblyState,
  type DocumentAssemblyOptions,
  type DocumentReader,
  type FigSessionCheckpoint,
  type FigSessionResume
} from './assembly'
import { loadPageTransaction } from './load-transaction'
import { buildPages, readPages } from './page-builder'
import {
  packGroup,
  type PlainLayerGroup,
  type PlainLayers,
  type PlainLayerSource
} from './plain-layers'
import { createArchiveDocumentReader, type DocumentPage } from './read'
import { mergeSavedOrder } from './saved-order'

type Archive = ReturnType<typeof createArchiveDocumentReader>

/**
 * Tells whether the document was edited since it opened. Loading a page and laying one out are no
 * edits. A document from an earlier session may have been, and counts as edited.
 */
class EditWatch {
  constructor(
    graph: SceneGraph,
    public isEdited: boolean
  ) {
    if (isEdited) return
    const check = () => {
      if (graph.isApplyingImportedState || graph.isApplyingDerivedLayout) return
      this.isEdited = true
      stop()
    }
    const stop = graph.observeNodeChanges({ before: check, created: check })
  }
}

/** What is loaded of a file: whole pages, and layers of the pages that are not. */
class LoadedParts {
  readonly pages: Set<string>
  readonly layers: Set<string>

  constructor(
    private readonly reader: DocumentReader,
    { loadedPageIds, loadedLayerIds }: Partial<FigSessionCheckpoint> = {}
  ) {
    this.pages = new Set(loadedPageIds)
    this.layers = new Set(loadedLayerIds)
  }

  /** The layers directly on a page that are not loaded, from back to front. */
  missing(pageId: string): string[] {
    if (this.pages.has(pageId)) return []
    return this.reader.topLevelIds(pageId).filter((id) => !this.layers.has(id))
  }

  addLayers(ids: Iterable<string>): void {
    for (const id of ids) this.layers.add(id)
  }

  addPage(pageId: string): void {
    this.pages.add(pageId)
    for (const id of this.reader.topLevelIds(pageId)) this.layers.delete(id)
  }
}

/**
 * An open `.fig` file, whose pages go into its document when they are asked for, whole or some
 * layers at a time.
 */
export class FigDocumentSession {
  /** The pages of the file, in order. */
  readonly pages: readonly DocumentPage[]
  readonly graph: SceneGraph
  private readonly state: AssemblyState
  private readonly loaded: LoadedParts
  private readonly edits: EditWatch
  private recordInfo?: FigArchiveRecordInfo

  constructor(
    private readonly archive: Archive,
    private readonly options: DocumentAssemblyOptions,
    resume?: FigSessionResume
  ) {
    const { reader, blobs, fonts, figKiwiVersion, figSchemaDeflated } = archive
    this.pages = reader.pages
    if (resume) this.state = resumeAssembly(resume, reader, options)
    else {
      const content = readPages(reader, options)
      this.state = buildPages(startAssembly(reader, options), content, { blobs })
    }
    const { graph } = this.state
    this.graph = graph
    graph.figKiwiVersion = figKiwiVersion
    graph.figSchemaDeflated = figSchemaDeflated
    // The document may have other fonts by now than when it was saved.
    if (!resume) graph.fonts = fonts
    this.loaded = new LoadedParts(reader, resume?.checkpoint)
    this.edits = new EditWatch(graph, resume !== undefined)
  }

  /** The pages loaded whole. */
  get loadedPageIds(): ReadonlySet<string> {
    return new Set(this.loaded.pages)
  }

  /** What another session needs to go on from here. It shares nothing with this one. */
  checkpoint(): FigSessionCheckpoint {
    const { pages, layers } = this.loaded
    return structuredClone({
      ...checkpointAssembly(this.state),
      loadedPageIds: [...pages],
      loadedLayerIds: [...layers]
    })
  }

  /** The page of the document that a page of the file became. */
  graphPageId(sourcePageId: string): string | undefined {
    const isPage = this.pages.some(({ id }) => id === sourcePageId)
    return isPage ? this.state.sources.get(sourcePageId) : undefined
  }

  /** The numbers that records and blobs added to the file go on from. */
  archiveRecordInfo(): FigArchiveRecordInfo {
    const { records, blobs, images, writtenPages } = this.archive
    this.recordInfo ??= figArchiveRecordInfo({
      records,
      blobCount: blobs.length,
      imageHashes: images.map(([hash]) => hash),
      writtenPageIds: writtenPages.map(({ id }) => id)
    })
    return this.recordInfo
  }

  /** The layers directly on a page, loaded or not, from back to front. */
  topLevelIds(pageId: string): string[] {
    return this.archive.reader.topLevelIds(pageId)
  }

  /** Those of `topLevelIds` that are left to load. */
  pendingLayerIds(pageId: string): string[] {
    return this.loaded.missing(pageId)
  }

  /** Loads what is left of a page. `onProgress` is called now and then while it does. */
  loadPage(pageId: string, onProgress?: () => void): void {
    if (this.loaded.pages.has(pageId)) return
    const { reader } = this.archive
    const missing = this.loaded.missing(pageId)
    const isWhole = missing.length === reader.topLevelIds(pageId).length
    const part = isWhole
      ? reader.selectPages(new Set([pageId]))
      : reader.selectLayers(pageId, new Set(missing))
    this.load(part, onProgress, () => {
      this.restoreCode(missing)
      this.loaded.addPage(pageId)
    })
  }

  /**
   * Loads some of the layers directly on a page, as they are once the page is whole, so that it
   * can be shown before it is.
   */
  loadLayers(pageId: string, ids: readonly string[], onProgress?: () => void): void {
    const wanted = new Set(ids)
    const missing = this.loaded.missing(pageId)
    const layers = new Set(missing.filter((id) => wanted.has(id)))
    if (layers.size === 0) return
    this.load(this.archive.reader.selectLayers(pageId, layers), onProgress, () => {
      this.restoreCode(layers)
      if (layers.size === missing.length) this.loaded.addPage(pageId)
      else this.loaded.addLayers(layers)
    })
  }

  /**
   * Reads layers directly on a page as packed layers, for another graph: this one lists them on
   * the page and has nothing else of them. It takes the next ones, but for those in `skipped`,
   * until it went through about `limit` layers with all they hold. `left` has the ones that need
   * more than their own records, for `loadLayers`.
   */
  packLayers(
    pageId: string,
    limit = Infinity,
    skipped: ReadonlySet<string> = new Set()
  ): Pick<PlainLayers, 'packed' | 'left'> {
    const next = this.loaded.missing(pageId).filter((id) => !skipped.has(id))
    const page = this.packablePage(pageId)
    if (!page) return { left: next }
    const { written, others } = this.apartFromWritten(next)
    const { groups, left: more } = page.plain.find(pageId, others, limit, this.isTaken)
    const left = [...written, ...more]
    const [group] = groups as [PlainLayerGroup?]
    if (!group) return { left }
    const converted = page.plain.convert(page.id, group)
    this.listPacked(page.id, converted)
    return { packed: converted.packed, left: [...left, ...converted.left] }
  }

  /**
   * All that `packLayers` could read of a page, in groups of about `size` layers to convert on
   * other threads, from `source`. Their results go to `addPacked`.
   */
  findPlainLayers(
    pageId: string,
    size: number
  ): { graphPageId: string; groups: PlainLayerGroup[]; source: PlainLayerSource } | undefined {
    const page = this.packablePage(pageId)
    if (!page) return undefined
    const { others } = this.apartFromWritten(this.loaded.missing(pageId))
    const { groups } = page.plain.find(pageId, others, Infinity, this.isTaken, size)
    return { graphPageId: page.id, groups, source: page.plain.source }
  }

  /**
   * Lists the layers another thread converted. Those it could not are left to load, and so is a
   * whole group when some of it was loaded in the meantime.
   */
  addPacked(
    pageId: string,
    group: PlainLayerGroup,
    converted: FigLayers
  ): PackedLayers | undefined {
    const page = this.packablePage(pageId)
    if (!page || group.ids.some(this.isTaken)) return undefined
    const layers = packGroup(page.id, group, converted)
    this.listPacked(page.id, layers)
    return layers.packed
  }

  /** Gives the artboards in these layers, just loaded, the code they were written as. */
  private restoreCode(layerIds: Iterable<string>): void {
    const { graph, state, archive } = this
    const loaded = new Set(layerIds)
    const pages = archive.writtenPages.filter(({ top }) => loaded.has(top))
    if (pages.length === 0) return
    graph.applyImportedStateDuring(() => {
      for (const page of pages) {
        const id = state.sources.get(page.id)
        if (id && graph.hasNode(id)) restoreWrittenPage(graph, id, page)
      }
    })
  }

  /** Packed layers have no code: those with some are loaded one by one. */
  private apartFromWritten(ids: readonly string[]) {
    const tops = new Set(this.archive.writtenPages.map(({ top }) => top))
    const [written, others] = partition(ids, (id) => tops.has(id))
    return { written, others }
  }

  private load(part: DocumentReader, onProgress: (() => void) | undefined, done: () => void): void {
    // Reading a page with many components takes a while too, and says so from the start.
    const options = onProgress ? { ...this.options, onProgress } : this.options
    loadPageTransaction(this.state, part.dependencyClosure, () => {
      const { isEdited } = this.edits
      buildPages(this.state, readPages(part, options), { blobs: this.archive.blobs, isEdited })
      done()
    })
  }

  private readonly isTaken = (id: string): boolean =>
    this.state.sources.has(id) || this.graph.isEntityIdTaken(id)

  /**
   * A page and what reads packed layers of it, where that can be: the engine has to run, and
   * layers of an edited document have more to follow than their records.
   */
  private packablePage(pageId: string) {
    const id = this.state.sources.get(pageId)
    if (!id || this.edits.isEdited || !this.graph.hasNode(id)) return undefined
    const plain = this.archive.plainLayers
    return plain && { id, plain }
  }

  private listPacked(pageId: string, { packed, taken }: PlainLayers): void {
    if (!packed) return
    const { graph, state } = this
    state.savedOrderKey ??= (id) => this.archive.reader.orderKeyOf(id)
    const added = new Set(taken)
    const current = graph.getNode(pageId)?.childIds ?? []
    const childIds = mergeSavedOrder(graph, current, taken, {
      isNew: (id) => added.has(id),
      keyOfMissing: state.savedOrderKey
    })
    graph.applyImportedStateDuring(() => graph.updateNode(pageId, { childIds }))
    for (const id of packed.ids) state.sources.set(id, id)
    this.loaded.addLayers(taken)
  }
}

/** Opens a `.fig` file without loading a page, or goes on with one from its checkpoint. */
export function createFigDocumentSession(
  bytes: ArrayBuffer,
  options: DocumentAssemblyOptions = {},
  resume?: FigSessionResume
): FigDocumentSession {
  const archive = createArchiveDocumentReader(bytes, new Set())
  const images = options.images ?? new Map(archive.images)
  return new FigDocumentSession(archive, { ...options, images }, resume)
}
