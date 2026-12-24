import { markRaw, shallowRef, type ShallowRef } from 'vue'

import {
  createSelectiveLibraryRevision,
  discoverPublishableLibraryChanges,
  ensureLibraryAssetKeys,
  libraryAssetForComponent,
  materializeLibraryAsset,
  publishableLibraryRoots,
  readSourceLibraryPublication,
  summarizeLibraryUpdate,
  writeSourceLibraryPublication,
  type ComponentLibraryRevision,
  type LibraryAssetChange,
  type LibraryCatalog,
  type LibrarySummary,
  type LibraryUpdateSummary,
  type MaterializedLibraryAsset,
  type PublishLibraryInput
} from '@kalka/core/library'
import type {
  ComponentCatalog,
  ComponentCatalogInsertInput,
  ComponentCatalogLibraryAsset
} from '@kalka/core/tools'
import type { SceneGraph, SourceLibraryPublication, SymbolLink } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/session'

import { BuiltinLibraryCatalog } from './catalog/builtin'
import { LocalLibraryCatalog } from './catalog/local'
import { RoutedLibraryCatalog, type LibraryCatalogSource } from './catalog/routed'
import { readLibraryPriority, writeLibraryCatalogSource, writeLibraryPriority } from './preferences'
import { LibraryRevisions } from './revisions'
import {
  findUpdateGroups,
  libraryAssetId,
  moveInstances,
  planGroupUpdate,
  type LibraryAssetInstances,
  type LibraryAssetUpdateGroup
} from './updates'

export { libraryAssetId }

/** An asset of a library the document has enabled. */
export interface EnabledLibraryAsset extends ComponentCatalogLibraryAsset {
  /** The page its author gave it: its documentation, or the work it was made from. */
  link: SymbolLink | null
}

type ComponentFilter = Parameters<ComponentCatalog['listComponents']>[0]

interface PublicationRequest extends Pick<
  PublishLibraryInput,
  'libraryId' | 'name' | 'description'
> {
  /** The changes to publish, by asset key; a first publication may name layers instead. */
  selectedAssetKeys: ReadonlySet<string>
}

/** A revision's assets, as the assets panel and agents list them. */
function listedAssets(
  { manifest, graph }: ComponentLibraryRevision,
  enabled: boolean
): EnabledLibraryAsset[] {
  const { libraryId, name: libraryName, revisionId } = manifest
  const priority = readLibraryPriority(libraryId)
  return manifest.assets.map((asset) => {
    const link = graph.getNode(asset.sourceNodeId)?.symbolLinks.at(0) ?? null
    return { asset, libraryId, libraryName, revisionId, enabled, priority, link }
  })
}

/** Uses component libraries in open documents, and publishes documents as libraries. */
export class LibraryService implements ComponentCatalog {
  /** The libraries there are, as last listed. */
  readonly summaries: ShallowRef<LibrarySummary[]> = shallowRef([])
  /** What the open document can insert. */
  readonly enabledAssets: ShallowRef<EnabledLibraryAsset[]> = shallowRef([])
  /** The open document's libraries that have a newer revision. */
  readonly updates: ShallowRef<LibraryUpdateSummary[]> = shallowRef([])

  readonly #sources: RoutedLibraryCatalog | null
  readonly #catalog: LibraryCatalog
  readonly #revisions: LibraryRevisions
  #editor: EditorStore | null = null
  #refreshes = 0

  constructor(catalog: LibraryCatalog = new RoutedLibraryCatalog(new LocalLibraryCatalog())) {
    this.#sources = catalog instanceof RoutedLibraryCatalog ? catalog : null
    this.#catalog = markRaw(new BuiltinLibraryCatalog(catalog))
    this.#revisions = new LibraryRevisions(this.#catalog)
  }

  get catalogSource(): LibraryCatalogSource {
    return this.#sources?.source ?? 'local'
  }

  useLocalCatalog(): void {
    this.#sources?.useLocal()
    writeLibraryCatalogSource('local')
  }

  useStorageCatalog(shared: LibraryCatalog): void {
    this.#sources?.useStorage(shared)
    writeLibraryCatalogSource('storage')
  }

  /** Names the document that agents list components for and insert them in. */
  bindEditor(editor: EditorStore): void {
    this.#editor = editor
  }

  setPriority(libraryId: string, priority: number): void {
    writeLibraryPriority(libraryId, priority)
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const libraries = await this.#catalog.listLibraries()
    this.summaries.value = libraries
    return libraries
  }

  async listComponents(filter: ComponentFilter): Promise<EnabledLibraryAsset[]> {
    const name = filter.name?.trim().toLowerCase() ?? ''
    const found: EnabledLibraryAsset[] = []
    for (const { libraryId, latestRevisionId } of await this.#catalog.listLibraries()) {
      const enabled = this.#editor?.graph.enabledLibraries.get(libraryId)?.enabled ?? false
      if (filter.libraryId && filter.libraryId !== libraryId) continue
      if (filter.enabledOnly && !enabled) continue
      const latest = await this.#revisions.get(libraryId, latestRevisionId)
      found.push(...listedAssets(latest, enabled))
    }
    return found
      .filter(({ asset }) => asset.name.toLowerCase().includes(name))
      .sort((a, b) => b.priority - a.priority)
  }

  async insertComponent(
    input: ComponentCatalogInsertInput
  ): Promise<{ id: string; componentId: string }> {
    const editor = this.#editor
    if (!editor) throw new Error('No active editor is bound to the library catalog')
    const { libraryId, assetKey, variantValues, x, y } = input
    const revisionId = input.revisionId ?? editor.graph.enabledLibraries.get(libraryId)?.revisionId
    if (!revisionId) throw new Error(`Library is not enabled: ${libraryId}`)

    const asset = await this.materialize(editor, libraryId, revisionId, assetKey)
    const variant =
      variantValues && asset.componentSetId
        ? editor.findVariantByValues(asset.componentSetId, variantValues)
        : null
    const componentId = variant?.id ?? asset.componentId
    const parentId = input.parentId ?? editor.state.currentPageId
    const id = editor.createInstanceFromComponent(componentId, x, y, parentId)
    if (!id) throw new Error(`Failed to insert library component: ${assetKey}`)
    editor.requestRender()
    return { id, componentId }
  }

  getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    return this.#revisions.get(libraryId, revisionId)
  }

  /**
   * Reads again what the document's libraries hold and which have a newer revision. A library
   * that cannot be read is left out, and a refresh that a later one overtook changes nothing.
   */
  async refresh(editor: EditorStore): Promise<void> {
    this.#editor = editor
    const refresh = ++this.#refreshes
    const isOvertaken = () => refresh !== this.#refreshes
    const libraries = await this.#catalog.listLibraries()
    if (isOvertaken()) return
    this.summaries.value = libraries
    const latestIds = new Map(libraries.map((item) => [item.libraryId, item.latestRevisionId]))
    const assets: EnabledLibraryAsset[] = []
    const updates: LibraryUpdateSummary[] = []
    for (const { libraryId, revisionId, enabled } of editor.graph.enabledLibraries.values()) {
      const used = enabled ? await this.#revisions.tryGet(libraryId, revisionId) : null
      if (!used) continue
      assets.push(...listedAssets(used, true).map((asset) => ({ ...asset, revisionId })))
      const latestId = latestIds.get(libraryId)
      if (!latestId || latestId === revisionId) continue
      const latest = await this.#revisions.tryGet(libraryId, latestId)
      const update = latest && summarizeLibraryUpdate(used, latest)
      if (update) updates.push(update)
    }
    if (isOvertaken()) return
    this.enabledAssets.value = assets
    this.updates.value = updates
  }

  async enable(editor: EditorStore, libraryId: string, revisionId?: string): Promise<void> {
    const { manifest } = await this.#revisions.get(libraryId, revisionId)
    const binding = { libraryId, revisionId: manifest.revisionId, enabled: true }
    editor.graph.enabledLibraries.set(libraryId, binding)
    await this.refresh(editor)
  }

  async disable(editor: EditorStore, libraryId: string): Promise<void> {
    const { enabledLibraries } = editor.graph
    const binding = enabledLibraries.get(libraryId)
    if (binding) enabledLibraries.set(libraryId, { ...binding, enabled: false })
    await this.refresh(editor)
  }

  /** Brings an asset of a library's revision into the document, unless it is there already. */
  async materialize(
    editor: EditorStore,
    libraryId: string,
    revisionId: string,
    assetKey: string
  ): Promise<MaterializedLibraryAsset> {
    const revision = await this.#revisions.get(libraryId, revisionId)
    const asset = materializeLibraryAsset(editor.graph, revision, assetKey)
    editor.requestRender()
    return asset
  }

  /**
   * Brings an enabled library's asset, named by `libraryAssetId`, into the document and returns
   * its component, or null when no enabled library has it.
   */
  async materializeEnabledAsset(editor: EditorStore, id: string): Promise<string | null> {
    const listed = this.enabledAssets.value.find(
      ({ libraryId, asset }) => libraryAssetId(libraryId, asset.key) === id
    )
    if (!listed) return null
    const { libraryId, revisionId, asset } = listed
    return (await this.materialize(editor, libraryId, revisionId, asset.key)).componentId
  }

  /** The document's instances that show an older version of their asset, by asset. */
  getUpdateGroups({ graph }: EditorStore): Promise<LibraryAssetUpdateGroup[]> {
    return findUpdateGroups(graph, this.summaries.value, this.#revisions)
  }

  /** Moves one instance to the latest version of its asset. */
  async applyInstanceUpdate(editor: EditorStore, instanceId: string): Promise<void> {
    const instance = editor.graph.getNode(instanceId)
    const component = editor.graph.getNode(instance?.componentId ?? '')
    if (instance?.type !== 'INSTANCE' || !component) return
    const identity = libraryAssetForComponent(editor.graph, component.id)
    const library = this.summaries.value.find((item) => item.libraryId === identity?.libraryId)
    if (!identity || !library || library.latestRevisionId === identity.revisionId) return
    const { libraryId, assetKey } = identity
    await this.applyUpdateGroups(
      editor,
      [{ libraryId, assetKey, instanceIds: [instanceId] }],
      `Update ${component.name}`
    )
  }

  /** Moves the groups' instances to the latest version of their assets, as one undo step. */
  async applyUpdateGroups(
    editor: EditorStore,
    groups: LibraryAssetInstances[],
    label = 'Update library assets'
  ): Promise<void> {
    const latest = new Map<string, ComponentLibraryRevision>()
    for (const { libraryId } of groups)
      if (!latest.has(libraryId)) latest.set(libraryId, await this.#revisions.get(libraryId))
    const moves = groups.flatMap((group) => {
      const revision = latest.get(group.libraryId)
      return revision ? planGroupUpdate(editor.graph, revision, group) : []
    })
    if (moves.length === 0) return
    moveInstances(editor, moves, label)
    await this.refresh(editor)
  }

  /** What changed in a document since it was last published, if it ever was. */
  async discoverPublicationChanges({ graph }: EditorStore): Promise<{
    publication: SourceLibraryPublication | null
    changes: LibraryAssetChange[]
  }> {
    const publication = readSourceLibraryPublication(graph)
    if (!publication) return { publication, changes: [] }
    ensureLibraryAssetKeys(graph)
    const previous = await this.#revisions.get(publication.libraryId, publication.revisionId)
    const { changes } = await discoverPublishableLibraryChanges(previous, graph)
    return { publication, changes }
  }

  /** Publishes the picked changes of a document, and notes in it what it was published as. */
  async publishSelected(
    { graph }: EditorStore,
    request: PublicationRequest
  ): Promise<ComponentLibraryRevision> {
    const publication = readSourceLibraryPublication(graph)
    const revision = publication
      ? await this.#publishAgain(graph, publication, request)
      : await this.#publishFirst(graph, request)
    const { libraryId, revisionId, name } = this.#revisions.keep(revision).manifest
    const { catalogSource } = this
    writeSourceLibraryPublication(graph, { libraryId, revisionId, name, catalogSource })
    await this.listLibraries()
    return revision
  }

  #publishFirst(graph: SceneGraph, request: PublicationRequest): Promise<ComponentLibraryRevision> {
    const { libraryId, name, description, selectedAssetKeys: picked } = request
    const assetNodeIds = publishableLibraryRoots(graph)
      .filter(({ id, componentKey }) => picked.has(id) || picked.has(componentKey ?? ''))
      .map((root) => root.id)
    ensureLibraryAssetKeys(graph, assetNodeIds)
    return this.#catalog.publishRevision({ libraryId, name, description, graph, assetNodeIds })
  }

  async #publishAgain(
    graph: SceneGraph,
    { libraryId, revisionId }: SourceLibraryPublication,
    { name, description, selectedAssetKeys }: PublicationRequest
  ): Promise<ComponentLibraryRevision> {
    ensureLibraryAssetKeys(graph)
    const previous = await this.#revisions.get(libraryId, revisionId)
    const next = await createSelectiveLibraryRevision({
      previous,
      sourceGraph: graph,
      selectedAssetKeys,
      name,
      description
    })
    // The catalog makes the revision it stores from the layers of this one.
    const { assets, ...details } = next.manifest
    return this.#catalog.publishRevision({
      libraryId,
      name: details.name,
      description: details.description,
      publishedAt: details.publishedAt,
      previousRevisionId: details.previousRevisionId,
      graph: next.graph,
      assetNodeIds: assets.map((asset) => asset.sourceNodeId)
    })
  }
}

let shared: LibraryService | null = null

/** The app's one library service. */
export function useLibraryService(): LibraryService {
  shared ??= new LibraryService()
  return shared
}
