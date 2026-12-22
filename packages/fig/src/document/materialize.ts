import type { FigLayers } from '@kalka/engine'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import {
  FIGMA_INTER_VERSION,
  generateId,
  KALKA_PLUGIN_DATA,
  type PackedLayers,
  SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { compareOrderKeys } from '@kalka/scene-graph/order-keys'

import {
  createEditedInstanceFinder,
  reconcileLiveComponentEdits,
  syncSourceLayers
} from '../instance-overrides/live-component-edits'
import {
  materializeInstance,
  type MaterializedInstance
} from '../instance-overrides/materialize-instance'
import type {
  InstanceOccurrence,
  InterpretInstanceOptions
} from '../instance-overrides/occurrence/types'
import {
  reconcileOccurrenceStructure,
  linkInstanceSourceChildren,
  mapMaterializedComponentNodes,
  mapInstanceSourceChildren,
  type MaterializedComponentOccurrence
} from '../instance-overrides/source-children'
import { convertNodeChange } from '../node-change'
import { applyGridAnchors, gridCell } from '../node-change/grid'
import { importHandoffRecords } from '../node-change/handoff'
import { annotationCategoriesOf } from '../node-change/handoff-categories'
import { embeddedImages } from '../node-change/images'
import { readNodeChangePluginData } from '../node-change/plugin-data'
import { importLegacyFlowStarts } from '../node-change/prototype'
import { figArchiveRecordInfo, type FigArchiveRecordInfo } from '../record-patch'
import { applyDocumentLayoutBindings } from './bindings/layout'
import { applyDocumentPaintBindings } from './bindings/paint'
import type { BindingReferenceDiagnostic } from './bindings/references'
import { applyDocumentValueBindings } from './bindings/values'
import {
  checkpointComponent,
  restoreComponentCheckpoint,
  type ComponentCheckpoint
} from './component/checkpoint'
import { linkComponentPropertyValues, resolveVariantPropertyValues } from './component/values'
import type { ComponentConstruction } from './components'
import { loadPageTransaction } from './load-transaction'
import { applyDocumentMetadata } from './metadata'
import { packGroup, type PlainLayerGroup } from './plain-layers'
import { createArchiveDocumentReader, createDocumentReader } from './read'
import { materializeVariableResources } from './variables'

export interface DocumentAssemblyOptions extends InterpretInstanceOptions {
  /** Restrict scene population to these source pages plus required component ownership. */
  pageIds?: ReadonlySet<string>
  images?: ReadonlyMap<string, Uint8Array>
  /** A resource record the materializer does not convert; acknowledged rather than dropped. */
  onUnsupportedResource?: (resource: NodeChange) => void
  onUnresolvedBinding?: (diagnostic: BindingReferenceDiagnostic) => void
}

/** Assemble every page of an archive into one graph. */
export function materializeDocument(
  changes: readonly NodeChange[],
  blobs: Uint8Array[] = [],
  options: DocumentAssemblyOptions = {}
): AssemblyState {
  return materializeReader(createDocumentReader(changes, options.pageIds), blobs, options)
}

/** Own parsed archive records; do not create a second full source tree. */
export function materializeFigArchive(
  bytes: ArrayBuffer,
  options: DocumentAssemblyOptions = {}
): AssemblyState {
  const archive = createArchiveDocumentReader(bytes, options.pageIds)
  const images = options.images ?? new Map(archive.images)
  const state = materializeReader(archive.reader, archive.blobs, { ...options, images })
  state.graph.fonts = archive.fonts
  return state
}

export interface AssemblyState {
  graph: SceneGraph
  nextImportedId: number
  /** Every GUID the archive's records keep, on pages loaded or not; minted ids skip them. */
  recordIds: ReadonlySet<string>
  sources: Map<string, string>
  components: Map<string, MaterializedComponentOccurrence>
  componentIds: Map<string, string>
  savedSizeNodes: Set<string>
  /** Component property types by definition id, carried across page loads. */
  definitionTypes?: Map<string, string>
  /**
   * The annotation categories of a file Figma wrote, whose annotations, measurements and dev
   * statuses its layers' records bring in; null for a file Kalka wrote, which keeps its own.
   */
  handoffCategories?: ReturnType<typeof annotationCategoriesOf> | null
  /** Where the file saved a layer among its siblings, for the layers `packLayers` read. */
  savedOrderKey?: (id: string) => string | null
}

export interface FigSessionCheckpoint {
  /** Continuation of the import's counter ids, including ids consumed then deleted. */
  nextImportedId?: number
  sources: Array<[string, string]>
  componentIds: Array<[string, string]>
  savedSizeNodeIds: string[]
  loadedPageIds: string[]
  /** Top-level layers loaded on pages not loaded whole yet. */
  loadedLayerIds?: string[]
  components: Array<[string, ComponentCheckpoint]>
}

export interface FigSessionResume {
  graph: SceneGraph
  checkpoint: FigSessionCheckpoint
}

function restoreAssemblyState(
  resume: FigSessionResume,
  reader: ReturnType<typeof createDocumentReader>,
  options: DocumentAssemblyOptions
): AssemblyState {
  const { graph, checkpoint } = resume
  const components = new Map<string, MaterializedComponentOccurrence>()
  for (const [id, entry] of checkpoint.components) {
    // One deleted since is read again from the archive when a page still shows it.
    if (!graph.getNode(entry.rootId)) continue
    components.set(id, restoreComponentCheckpoint(graph, reader.readComponent(id, options), entry))
  }
  return {
    graph,
    nextImportedId: checkpoint.nextImportedId ?? inferNextImportedId(graph),
    recordIds: reader.recordIds,
    components,
    sources: new Map(checkpoint.sources),
    componentIds: new Map(checkpoint.componentIds),
    savedSizeNodes: new Set(checkpoint.savedSizeNodeIds)
  }
}

export function createFigDocumentSession(
  bytes: ArrayBuffer,
  options: DocumentAssemblyOptions = {},
  resume?: FigSessionResume
) {
  const archive = createArchiveDocumentReader(bytes, new Set())
  const sessionOptions = { ...options, images: options.images ?? new Map(archive.images) }
  const state: AssemblyState = resume
    ? restoreAssemblyState(resume, archive.reader, sessionOptions)
    : materializeReader(archive.reader, archive.blobs, sessionOptions)
  state.graph.figKiwiVersion = archive.figKiwiVersion
  state.graph.figSchemaDeflated = archive.figSchemaDeflated
  // A resumed session's graph kept its fonts, which may have changed since the archive was read.
  if (!resume) state.graph.fonts = archive.fonts
  const loaded = new Set<string>(resume?.checkpoint.loadedPageIds)
  const loadedLayers = new Set<string>(resume?.checkpoint.loadedLayerIds)
  const load = (
    reader: ReturnType<typeof archive.reader.selectPages>,
    onProgress: (() => void) | undefined,
    done: () => void
  ): void => {
    loadPageTransaction(state, reader.dependencyClosure, () => {
      materializeReader(reader, archive.blobs, sessionOptions, state, edits.edited, onProgress)
      done()
    })
  }
  const edits = watchGraphEdits(state.graph, resume !== undefined)
  const isTaken = (id: string) => state.sources.has(id) || state.graph.isEntityIdTaken(id)
  /** The graph's id of a page whose layers may be read packed. */
  const packablePageId = (pageId: string): string | undefined => {
    const id = state.sources.get(pageId)
    return id && !edits.edited && state.graph.hasNode(id) ? id : undefined
  }
  /** Lists layers read packed on their page, which is all this graph keeps of them. */
  const listPacked = (graphPageId: string, packed: PackedLayers, taken: string[]): void => {
    const { graph } = state
    state.savedOrderKey ??= (id) => archive.reader.orderKeyOf(id)
    const added = new Set(taken)
    const childIds = mergeSavedOrder(
      graph,
      graph.getNode(graphPageId)?.childIds ?? [],
      taken,
      { has: (id) => !added.has(id) },
      state.savedOrderKey
    )
    graph.applyImportedStateDuring(() => graph.updateNode(graphPageId, { childIds }))
    for (const id of packed.ids) state.sources.set(id, id)
    for (const id of taken) loadedLayers.add(id)
  }
  let recordInfo: FigArchiveRecordInfo | undefined
  return {
    checkpoint(): FigSessionCheckpoint {
      return structuredClone({
        nextImportedId: state.nextImportedId,
        sources: [...state.sources],
        componentIds: [...state.componentIds],
        savedSizeNodeIds: [...state.savedSizeNodes],
        loadedPageIds: [...loaded],
        loadedLayerIds: [...loadedLayers],
        components: [...state.components].map(([id, component]) => [
          id,
          checkpointComponent(component)
        ])
      } satisfies FigSessionCheckpoint)
    },
    graph: state.graph,
    graphPageId(sourcePageId: string): string | undefined {
      return archive.reader.pages.some((page) => page.id === sourcePageId)
        ? state.sources.get(sourcePageId)
        : undefined
    },
    pages: archive.reader.pages,
    /** Where a patch of this archive starts its new GUIDs and blob indices. */
    archiveRecordInfo(): FigArchiveRecordInfo {
      recordInfo ??= figArchiveRecordInfo({
        records: archive.records,
        blobCount: archive.blobs.length,
        imageHashes: archive.images.map(([hash]) => hash)
      })
      return recordInfo
    },
    /** `onProgress` is called as the load advances, so a caller can tell a slow load from a stuck one. */
    loadPage(id: string, onProgress?: () => void): void {
      if (loaded.has(id)) return
      const layers = archive.reader.topLevelIds(id)
      const rest = layers.filter((layer) => !loadedLayers.has(layer))
      // A page started a few layers at a time loads the layers it has not loaded yet.
      const reader =
        rest.length < layers.length
          ? archive.reader.selectLayers(id, new Set(rest))
          : archive.reader.selectPages(new Set([id]))
      load(reader, onProgress, () => {
        loaded.add(id)
        for (const layer of layers) loadedLayers.delete(layer)
      })
    },
    /** A page's top-level layers in the order the file saved them, to load a few at a time. */
    topLevelIds(pageId: string): string[] {
      return archive.reader.topLevelIds(pageId)
    },
    /** The top-level layers of a page not loaded yet, in saved order; none once it is whole. */
    pendingLayerIds(pageId: string): string[] {
      if (loaded.has(pageId)) return []
      return archive.reader.topLevelIds(pageId).filter((id) => !loadedLayers.has(id))
    },
    /**
     * Loads some top-level layers of a page, and what they need, as loading the page would load
     * them: a large page then shows its first artboards long before its last.
     */
    loadLayers(pageId: string, ids: readonly string[], onProgress?: () => void): void {
      if (loaded.has(pageId)) return
      const layers = new Set(archive.reader.topLevelIds(pageId))
      const pending = ids.filter((id) => layers.has(id) && !loadedLayers.has(id))
      if (pending.length === 0) return
      load(archive.reader.selectLayers(pageId, new Set(pending)), onProgress, () => {
        for (const id of pending) loadedLayers.add(id)
        if ([...layers].every((id) => loadedLayers.has(id))) {
          loaded.add(pageId)
          for (const id of layers) loadedLayers.delete(id)
        }
      })
    },
    /**
     * Reads the next top-level layers of a page that need only their own records straight into
     * packed layers, until those and the ones it leaves out hold about `limit` layers. They are
     * for another graph: here only their page lists them, and they count as loaded. The ones left
     * out are for `loadLayers`. Those in `skipped` are neither.
     */
    packLayers(
      pageId: string,
      limit = Infinity,
      skipped?: ReadonlySet<string>
    ): { packed?: PackedLayers; left: string[] } {
      const pending = this.pendingLayerIds(pageId).filter((id) => !skipped?.has(id))
      const graphPageId = packablePageId(pageId)
      if (!graphPageId || !archive.plainLayers) return { left: pending }
      const { groups, left } = archive.plainLayers.find(pageId, pending, limit, isTaken)
      if (groups.length === 0) return { left }
      const { packed, taken, left: failed } = archive.plainLayers.convert(graphPageId, groups[0])
      if (packed) listPacked(graphPageId, packed, taken)
      return { packed, left: [...left, ...failed] }
    },
    /**
     * The layers `packLayers` would read of a page, in groups of about `size` layers for other
     * threads to convert, and what they convert them from. `addPacked` takes what comes back.
     */
    findPlainLayers(pageId: string, size: number) {
      const graphPageId = packablePageId(pageId)
      if (!graphPageId || !archive.plainLayers) return undefined
      const pending = this.pendingLayerIds(pageId)
      const { groups } = archive.plainLayers.find(pageId, pending, Infinity, isTaken, size)
      return { graphPageId, groups, source: archive.plainLayers.source }
    },
    /**
     * Counts a converted group as loaded, but for the top-level layers the engine refused; they,
     * and a whole group of which something was loaded since it was found, stay to be loaded.
     */
    addPacked(
      pageId: string,
      group: PlainLayerGroup,
      converted: FigLayers
    ): PackedLayers | undefined {
      const graphPageId = packablePageId(pageId)
      if (!graphPageId || group.ids.some(isTaken)) return undefined
      const { packed, taken } = packGroup(graphPageId, group, converted)
      if (packed) listPacked(graphPageId, packed, taken)
      return packed
    },
    get loadedPageIds(): ReadonlySet<string> {
      return new Set(loaded)
    }
  }
}

/**
 * Whether the graph may hold edits made since the file loaded, which a page load has to
 * reconcile its new instances with. A resumed session's graph may; a fresh one's does once a
 * layer changes outside page loads and derived layout, the edits the archive tracker counts.
 */
function watchGraphEdits(graph: SceneGraph, resumed: boolean): { readonly edited: boolean } {
  let edited = resumed
  if (edited) return { edited }
  const isEdit = () => !graph.isApplyingImportedState && !graph.isApplyingDerivedLayout
  const markEdited = () => {
    if (!isEdit()) return
    edited = true
    stop()
  }
  const stop = graph.observeNodeChanges({ before: markEdited, created: markEdited })
  return {
    get edited() {
      return edited
    }
  }
}

/** Definition types already in the graph; only needed once, or after a resume. */
function seedDefinitionTypes(graph: SceneGraph): Map<string, string> {
  const types = new Map<string, string>()
  for (const node of graph.nodesSetting('componentPropertyDefinitions'))
    for (const definition of node.componentPropertyDefinitions)
      types.set(definition.id, definition.type)
  return types
}

/**
 * The next id the import mints for a layer with no record of its own, such as a copy inside an
 * instance. It skips every GUID the archive's records keep, so a page loaded later still finds
 * its layers' GUIDs free.
 */
function mintImportedId(state: Pick<AssemblyState, 'nextImportedId' | 'recordIds'>): string {
  let id: string
  do id = `0:${state.nextImportedId++}`
  while (state.recordIds.has(id))
  return id
}

/**
 * A graph whose root takes the document record's GUID and whose first page an imported id, and
 * every later entity the production allocator's. The graph keeps its generator for life, and a
 * closure keeps every variable its scope shares with other closures, so the generator lives
 * here, away from the archive reader.
 */
function createImportedGraph(
  rootId: string | undefined,
  recordIds: ReadonlySet<string>
): { graph: SceneGraph; nextImportedId: number } {
  let initializing = true
  let root = rootId
  const counter = { nextImportedId: 1, recordIds }
  const graph = new SceneGraph(() => {
    if (!initializing) return generateId()
    const id = root ?? mintImportedId(counter)
    root = undefined
    return id
  })
  initializing = false
  return { graph, nextImportedId: counter.nextImportedId }
}

/**
 * The root's id: the one Kalka saved it under, or else the document record's GUID, which Figma
 * always saves as `0:0`.
 */
function documentRootId(document: NodeChange, recordIds: ReadonlySet<string>): string | undefined {
  const saved = readNodeChangePluginData(document, KALKA_PLUGIN_DATA.documentId)
  if (saved && !recordIds.has(saved)) return saved
  return document.guid && guidToString(document.guid)
}

function createAssemblyState(
  reader: ReturnType<typeof createDocumentReader>,
  options: DocumentAssemblyOptions
): AssemblyState {
  // Layers take their records' GUIDs and the rest counter ids, the same on every run, for CLI
  // inspection, patches, and rooms. Authored entities use the production allocator even when
  // created in a previously imported graph.
  const document = reader.documentRecord
  const { recordIds } = reader
  const imported = createImportedGraph(document && documentRootId(document, recordIds), recordIds)
  const { graph } = imported
  const state: AssemblyState = {
    graph,
    nextImportedId: imported.nextImportedId,
    recordIds,
    sources: new Map(),
    components: new Map(),
    componentIds: new Map(),
    savedSizeNodes: new Set(),
    handoffCategories:
      document && !readNodeChangePluginData(document, KALKA_PLUGIN_DATA.documentId)
        ? annotationCategoriesOf(document)
        : null
  }
  // Figma lays text out with Inter 3.19, so a document or a paste from it keeps that Inter.
  graph.interVersion = FIGMA_INTER_VERSION
  applyDocumentMetadata(graph, document)
  for (const [hash, bytes] of options.images ?? []) graph.images.set(hash, bytes.slice())
  graph.applyImportedStateDuring(
    () => materializeVariableResources(graph, reader.resources, options.onUnsupportedResource),
    () => mintImportedId(state)
  )
  for (const page of graph.getPages()) graph.deleteNode(page.id)
  return state
}

/** Compatibility with checkpoints saved before they carried the import counter. */
function inferNextImportedId(graph: SceneGraph): number {
  let next = 3
  const ids = [
    ...graph.nodeIds(),
    ...graph.variables.keys(),
    ...graph.variableCollections.keys(),
    ...[...graph.variableCollections.values()].flatMap((collection) =>
      collection.modes.map((mode) => mode.modeId)
    )
  ]
  for (const id of ids) {
    if (!/^0:\d+$/.test(id)) continue
    next = Math.max(next, Number(id.slice(2)) + 1)
  }
  return next
}

/**
 * Syncing a resumed load's new instances copies their component's sizes over the sizes Figma
 * derived for them, such as a field filling its resized instance. Puts the derived sizes back,
 * except along an axis whose component layer was edited live, which syncing rightly carried over:
 * the layer an owning instance maps it to, or its own component.
 */
function restoreDerivedSizes(
  graph: SceneGraph,
  derivedSizes: ReadonlyMap<string, { width: number; height: number }>
): void {
  graph.preserveSourceMetadataDuring(() => {
    for (const [id, size] of derivedSizes) {
      const node = graph.getNode(id)
      if (!node) continue
      const edited = new Set(
        syncSourceLayers(graph, node).flatMap((layer) => layer.source.editedFields)
      )
      const updates: Partial<SceneNode> = {}
      if (node.width !== size.width && !edited.has('width')) updates.width = size.width
      if (node.height !== size.height && !edited.has('height')) updates.height = size.height
      if (Object.keys(updates).length > 0) graph.updateNode(id, updates)
    }
  })
}

function materializeReader(
  reader: ReturnType<typeof createDocumentReader>,
  blobs: Uint8Array[],
  options: DocumentAssemblyOptions,
  previous?: AssemblyState,
  /** The graph may hold edits made since the file loaded, which new instances must take. */
  edited = false,
  onProgress?: () => void
): AssemblyState {
  for (const diagnostic of reader.bindingDiagnostics) {
    if (!options.onUnresolvedBinding)
      throw new Error(`Unresolved binding ${diagnostic.sourceId}: ${diagnostic.field}`)
    options.onUnresolvedBinding(diagnostic)
  }
  // Reading a large page and the components it places takes a while on its own.
  const readOptions = onProgress ? { ...options, onProgress } : options
  const pages = reader.pages.map((page) => reader.readPage(page.id, readOptions))
  const plan = reader.planComponents(pages, readOptions)
  const state = previous ?? createAssemblyState(reader, options)
  return state.graph.applyImportedStateDuring(
    () => materializeReaderInto(pages, plan, blobs, state, edited),
    () => mintImportedId(state)
  )
}

/** Adds the images `occurrence` and its layers carry in the message's blobs, by their paints' names. */
function addEmbeddedImages(
  graph: SceneGraph,
  occurrence: InstanceOccurrence,
  blobs: readonly Uint8Array[]
): void {
  const records: NodeChange[] = []
  const collect = (current: InstanceOccurrence): void => {
    records.push(current.properties)
    current.children.forEach(collect)
  }
  collect(occurrence)
  for (const [name, bytes] of embeddedImages(records, blobs))
    if (!graph.images.has(name)) graph.images.set(name, bytes.slice())
}

function pushTo(groups: Map<string, string[]>, key: string, id: string): void {
  const group = groups.get(key)
  if (group) group.push(id)
  else groups.set(key, [id])
}

/**
 * A parent's children once a pass has read records of them, which list them in the order the
 * file saved them. A parent the pass made gets that order. A parent the graph already had keeps
 * the order of the children it held, which may be an edit: a page already open, or one loaded
 * only for the components other pages use. Each child the pass added goes where the file saved
 * it among them, by order key: after the held child saved nearest before it, or before the first
 * held child when none is.
 */
function mergeSavedOrder(
  graph: SceneGraph,
  current: readonly string[],
  saved: readonly string[],
  existing: Pick<ReadonlySet<string>, 'has'>,
  /** The order key of a layer the graph does not have, because it was read packed. */
  savedOrderKey: (id: string) => string | null = () => null
): string[] {
  const savedIds = new Set(saved)
  const held = current.filter((id) => existing.has(id))
  if (held.length === 0) return [...savedIds, ...current.filter((id) => !savedIds.has(id))]
  const keyOf = (id: string) => {
    const node = graph.getNode(id)
    return node ? node.source.orderKey : savedOrderKey(id)
  }
  const heldIds = new Set(held)
  const anchors = held
    .flatMap((id) => {
      const key = keyOf(id)
      return key === null ? [] : [{ id, key }]
    })
    .sort((a, b) => compareOrderKeys(a.key, b.key))
  const before = new Map<string, string[]>()
  const after = new Map<string, string[]>()
  const unplaced: string[] = []
  const added = [...savedIds].filter((id) => !heldIds.has(id))
  for (const id of added) {
    const key = keyOf(id)
    if (key === null || anchors.length === 0) {
      unplaced.push(id)
      continue
    }
    // The number of held children saved before this one.
    let below = 0
    let end = anchors.length
    while (below < end) {
      const middle = (below + end) >> 1
      if (compareOrderKeys(anchors[middle].key, key) < 0) below = middle + 1
      else end = middle
    }
    if (below === 0) pushTo(before, anchors[0].id, id)
    else pushTo(after, anchors[below - 1].id, id)
  }
  const byKey = (ids: string[]) =>
    ids.sort((a, b) => compareOrderKeys(keyOf(a) ?? '', keyOf(b) ?? ''))
  const merged: string[] = []
  for (const id of held) {
    merged.push(...byKey(before.get(id) ?? []), id, ...byKey(after.get(id) ?? []))
  }
  merged.push(...unplaced)
  for (const id of current) if (!heldIds.has(id) && !savedIds.has(id)) merged.push(id)
  return merged
}

/**
 * The components of `plan` the graph had and that were deleted since. A page loaded now may
 * still show them: they are built again from the archive for its instances to take their layers
 * from, then deleted again, as those of the pages already loaded were left.
 */
function forgetDeletedComponents(
  { graph, components, componentIds }: AssemblyState,
  plan: readonly ComponentConstruction[]
): Set<string> {
  const deleted = new Set<string>()
  for (const { sourceId } of plan) {
    const id = componentIds.get(sourceId)
    if (!id || graph.getNode(id)) continue
    components.delete(sourceId)
    deleted.add(sourceId)
  }
  return deleted
}

function isInsideComponent(graph: SceneGraph, id: string): boolean {
  let parent = graph.getNode(graph.getNode(id)?.parentId ?? '')
  while (parent && parent.type !== 'COMPONENT') parent = graph.getNode(parent.parentId ?? '')
  return parent !== undefined
}

function materializeReaderInto(
  pages: InstanceOccurrence[],
  plan: ComponentConstruction[],
  blobs: Uint8Array[],
  state: AssemblyState,
  /** The graph may hold edits made since the file loaded, which new instances must take. */
  edited: boolean
): AssemblyState {
  const { graph } = state
  // The layers this pass adds, watched rather than found by listing the graph before and after:
  // a page loaded a few layers at a time runs many passes over a graph that keeps growing.
  const createdIds = new Set<string>()
  const stopWatching = graph.observeNodeChanges({
    before: () => undefined,
    created: (node) => createdIds.add(node.id)
  })
  try {
    return materializePass(pages, plan, blobs, state, edited, createdIds)
  } finally {
    stopWatching()
  }
}

function materializePass(
  pages: InstanceOccurrence[],
  plan: ComponentConstruction[],
  blobs: Uint8Array[],
  state: AssemblyState,
  edited: boolean,
  createdIds: ReadonlySet<string>
): AssemblyState {
  const { graph, sources, components, savedSizeNodes, componentIds } = state
  const existingNodeIds = { has: (id: string) => !createdIds.has(id) }
  const layoutScales = new Map<string, number>()
  /** The sizes Figma derived for this pass's instance layers, as materialized. */
  const derivedSizes = new Map<string, { width: number; height: number }>()
  const rememberDerivedSizes = (nodes: ReadonlyMap<InstanceOccurrence, SceneNode>): void => {
    for (const [occurrence, node] of nodes) {
      if (occurrence.derivedSize) {
        savedSizeNodes.add(node.id)
        derivedSizes.set(node.id, { width: node.width, height: node.height })
      }
      if (occurrence.layoutScale !== undefined) layoutScales.set(node.id, occurrence.layoutScale)
    }
  }
  /** A record's layer keeps the record's GUID, unless a layer has it already: a repeated record. */
  const recordId = ({ sourceId }: InstanceOccurrence): string | undefined =>
    graph.isEntityIdTaken(sourceId) ? undefined : sourceId
  const createShells = (occurrence: InstanceOccurrence, parentId: string): void => {
    if (occurrence.mainComponentId !== null) return
    const existingId = sources.get(occurrence.sourceId)
    if (existingId) {
      for (const child of occurrence.children) createShells(child, existingId)
      return
    }
    const { nodeType, props } = convertNodeChange(occurrence.properties, blobs)
    if (nodeType === 'DOCUMENT' || nodeType === 'VARIABLE')
      throw new Error(`Unsupported scene type ${nodeType}`)
    const id = recordId(occurrence)
    const node = id
      ? graph.createNodeWithId(id, nodeType, parentId, props)
      : graph.createNode(nodeType, parentId, props)
    sources.set(occurrence.sourceId, node.id)
    if (node.type === 'COMPONENT') componentIds.set(occurrence.sourceId, node.id)
    for (const child of occurrence.children) createShells(child, node.id)
  }
  /**
   * Shells for a component saved in a slot. A component inside it was built first, on the page
   * for want of a parent, and moves to its place.
   */
  const adoptBuilt = (component: InstanceOccurrence, pageId: string): void => {
    createShells(component, pageId)
    const place = (occurrence: InstanceOccurrence): void => {
      const parentId = sources.get(occurrence.sourceId)
      if (!parentId || occurrence.mainComponentId !== null) return
      for (const child of occurrence.children) {
        const id = sources.get(child.sourceId)
        const layer = id ? graph.getNode(id) : undefined
        if (layer?.type === 'COMPONENT' && layer.parentId === pageId)
          graph.insertChildAt(layer.id, parentId, graph.getChildren(parentId).length)
        place(child)
      }
    }
    place(component)
  }
  for (const occurrence of [...pages, ...plan.map((item) => item.occurrence)])
    addEmbeddedImages(graph, occurrence, blobs)
  const deleted = forgetDeletedComponents(state, plan)
  for (const page of pages) createShells(page, graph.rootId)
  /**
   * Instances a load into an edited graph must sync with their components, which may have changed
   * live since the file loaded. Only new instances: syncing a whole component would copy its
   * sizes over the sizes Figma derived for instances earlier pages already placed.
   */
  const resync = new Set<string>()
  const findEditedInstances = createEditedInstanceFinder(graph, components)
  const takeLiveEdits = (root: InstanceOccurrence, built: MaterializedInstance): void => {
    if (!edited) return
    reconcileLiveComponentEdits(graph, built)
    for (const id of findEditedInstances(root, built)) resync.add(id)
  }
  for (const item of plan) {
    if (components.has(item.sourceId)) continue
    // A slot's content has no layers of its own: only the instances that show it do. A component
    // saved in one is built on the page instead, or the whole document would not open.
    const savedParentId = sources.get(item.parentSourceId) ?? sources.get(item.pageSourceId)
    if (!savedParentId) throw new Error(`Unmaterialized component parent ${item.parentSourceId}`)
    const parentId = graph.getNode(savedParentId) ? savedParentId : graph.rootId
    if (!sources.has(item.parentSourceId)) adoptBuilt(item.occurrence, parentId)
    if (edited) reconcileOccurrenceStructure(item.occurrence, graph, components)
    const existingNodes = new Map<InstanceOccurrence, SceneNode>()
    /** Definitions an earlier step built inside this one: they keep the layers they have. */
    const nested: Array<[InstanceOccurrence, MaterializedComponentOccurrence]> = []
    const collectExisting = (node: InstanceOccurrence): void => {
      const id = sources.get(node.sourceId)
      const existing = id ? graph.getNode(id) : undefined
      if (existing) existingNodes.set(node, existing)
      // A definition deleted since it was built is built again, like any missing layer.
      const component =
        existing && node.properties.type === 'SYMBOL' ? components.get(node.sourceId) : undefined
      if (component) nested.push([node, component])
      else if (node.mainComponentId === null) node.children.forEach(collectExisting)
    }
    collectExisting(item.occurrence)
    const built = materializeInstance(graph, parentId, item.occurrence, componentIds, {
      blobs,
      sourceChildren: mapInstanceSourceChildren(item.occurrence, components),
      existingNodes,
      recordId
    })
    rememberDerivedSizes(built.nodes)
    // Linking and checkpoints address a nested definition's layers through this tree too.
    const nodes = new Map(built.nodes)
    for (const [node, component] of nested) {
      for (const [occurrence, layer] of mapMaterializedComponentNodes(node, component))
        nodes.set(occurrence, layer)
    }
    const materialized = { root: built.root, nodes }
    linkInstanceSourceChildren(item.occurrence, materialized, components)
    takeLiveEdits(item.occurrence, built)
    components.set(item.sourceId, { occurrence: item.occurrence, materialized })
    componentIds.set(item.sourceId, materialized.root.id)
    sources.set(item.sourceId, materialized.root.id)
  }
  /** Instances and components in the cells of a grid drawn on the page, which plain layers are not. */
  const placeInstancesInGrids = (occurrence: InstanceOccurrence): void => {
    const grid = graph.getNode(sources.get(occurrence.sourceId) ?? '')
    for (const child of occurrence.children) {
      const isComponent = child.properties.type === 'SYMBOL'
      if (child.mainComponentId === null && !isComponent) placeInstancesInGrids(child)
      else if (grid?.layoutMode === 'GRID') {
        const id = sources.get(child.sourceId)
        const gridPosition = gridCell(occurrence.properties, child.properties)
        if (id && createdIds.has(id) && gridPosition) graph.updateNode(id, { gridPosition })
      }
    }
  }
  const populateInstances = (occurrence: InstanceOccurrence): void => {
    if (occurrence.properties.type === 'SYMBOL') return
    const parentId = sources.get(occurrence.sourceId)
    if (!parentId) throw new Error(`Missing source container ${occurrence.sourceId}`)
    const ordered: string[] = []
    for (const child of occurrence.children) {
      if (edited) reconcileOccurrenceStructure(child, graph, components)
      if (child.mainComponentId !== null && !sources.has(child.sourceId)) {
        const materialized = materializeInstance(graph, parentId, child, componentIds, {
          blobs,
          sourceChildren: mapInstanceSourceChildren(child, components),
          recordId
        })
        rememberDerivedSizes(materialized.nodes)
        linkInstanceSourceChildren(child, materialized, components)
        takeLiveEdits(child, materialized)
        sources.set(child.sourceId, materialized.root.id)
      } else if (child.mainComponentId === null && child.properties.type !== 'SYMBOL')
        populateInstances(child)
      const id = sources.get(child.sourceId)
      if (!id) throw new Error(`Missing assembled child ${child.sourceId}`)
      // A layer moved live to another parent stays there; this only orders what the parent holds.
      if (graph.getNode(id)?.parentId === parentId) ordered.push(id)
    }
    const parent = graph.getNode(parentId)
    if (parent)
      graph.setNodeFieldsRaw(parentId, {
        childIds: mergeSavedOrder(
          graph,
          parent.childIds,
          ordered,
          existingNodeIds,
          state.savedOrderKey
        )
      })
  }
  for (const page of pages) populateInstances(page)
  for (const instanceId of resync) graph.syncInstance(instanceId)
  if (resync.size > 0) restoreDerivedSizes(graph, derivedSizes)
  // Layers name their styles by the styles' own IDs, which the records' GUIDs are, so they are
  // not renamed to the layers this page added.
  // These passes apply to the nodes this page added, not to the whole graph.
  const materialized = [...createdIds].flatMap((id) => graph.getNode(id) ?? [])
  state.definitionTypes ??= seedDefinitionTypes(graph)
  linkComponentPropertyValues(graph, sources, materialized, state.definitionTypes)
  graph.preserveSourceMetadataDuring(() => {
    resolveVariantPropertyValues(graph, materialized)
    applyDocumentLayoutBindings(graph, savedSizeNodes, materialized, layoutScales)
    applyDocumentPaintBindings(graph, materialized)
    applyDocumentValueBindings(graph, materialized)
    applyGridAnchors(graph, materialized)
    for (const page of pages) placeInstancesInGrids(page)
  })
  if (state.handoffCategories) importHandoffRecords(graph, pages, sources, state.handoffCategories)
  importLegacyFlowStarts(graph, pages, sources)
  for (const sourceId of deleted) {
    const id = componentIds.get(sourceId)
    // One inside a component read just now is a layer of that component, which keeps it.
    if (!id || isInsideComponent(graph, id)) continue
    graph.deleteNode(id)
    components.delete(sourceId)
  }
  return state
}
