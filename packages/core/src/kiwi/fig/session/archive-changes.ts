import { isEqual } from 'es-toolkit/predicate'

import { copyDeep, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** What a document says beside its layers and fonts. */
type DocumentSettings = Pick<
  SceneGraph,
  | 'variables'
  | 'variableCollections'
  | 'activeMode'
  | 'documentColorSpace'
  | 'enabledLibraries'
  | 'thumbnailNodeId'
>

/** The document as its file holds it, as far as edits made it differ. */
export interface ArchiveBaseline {
  /** The layers that edits changed, as they were. */
  before: ReadonlyMap<string, SceneNode>
  /** The layers that are not in the file. */
  created: ReadonlySet<string>
  /**
   * The layers that came from the file after an edit. It may already show in them, as in the
   * instances of an edited component, so no one knows how they were.
   */
  loadedAfterEdits: ReadonlySet<string>
  settings: DocumentSettings
}

/** What differs from the file, for writing only that. */
export interface ArchiveChangeSummary {
  /**
   * The layers that were added, changed or moved, or that lost a layer inside them. Some may be
   * gone by now.
   */
  touched: ReadonlySet<string>
  /** The variables, collections and modes that the file has. */
  resourceIds: ReadonlySet<string>
  /** The variables that are new, gone or no longer the same. */
  changedVariables: ReadonlySet<string>
  collectionsChanged: boolean
  /** Whether the record of the document itself changed, with its settings and fonts. */
  documentChanged: boolean
}

function settingsOf(graph: SceneGraph): DocumentSettings {
  return structuredClone({
    // The maps of a document can be ones that cannot be cloned, such as Vue's.
    variables: new Map(graph.variables),
    variableCollections: new Map(graph.variableCollections),
    activeMode: new Map(graph.activeMode),
    enabledLibraries: new Map(graph.enabledLibraries),
    documentColorSpace: graph.documentColorSpace,
    thumbnailNodeId: graph.thumbnailNodeId
  })
}

/** Whether maps hold the same in the same order, which the file keeps too. */
const isSameMap = (one: ReadonlyMap<string, unknown>, other: ReadonlyMap<string, unknown>) =>
  isEqual([...one], [...other])

function resourceIdsOf({ variables, variableCollections }: DocumentSettings): Set<string> {
  const modeIds = [...variableCollections.values()].flatMap(({ modes }) =>
    modes.map(({ modeId }) => modeId)
  )
  return new Set([...variables.keys(), ...variableCollections.keys(), ...modeIds])
}

/** Follows what edits do to a document from when its file was opened. */
class ArchiveTracker implements ArchiveBaseline {
  readonly before = new Map<string, SceneNode>()
  readonly created = new Set<string>()
  readonly loadedAfterEdits = new Set<string>()
  readonly settings: DocumentSettings
  readonly #touched = new Set<string>()
  readonly #resourceIds: ReadonlySet<string>
  /** Fonts are never changed, only replaced, so the same one is an unchanged one. */
  readonly #fonts: ReadonlyMap<string, unknown>

  constructor(readonly graph: SceneGraph) {
    this.settings = settingsOf(graph)
    this.#resourceIds = resourceIdsOf(this.settings)
    this.#fonts = new Map(graph.fonts)
    this.#follow()
  }

  /**
   * Whether what happens now is an edit. Loading a page is none, nor is laying it out as it opens
   * or once its fonts are there. What layout moves after an edit is.
   */
  #isEdit(): boolean {
    return !this.graph.isApplyingImportedState && !this.graph.isApplyingDerivedLayout
  }

  #follow(): void {
    const { graph, before, created, loadedAfterEdits } = this
    const loaded = (ids: readonly string[]) => {
      if (this.#touched.size > 0) for (const id of ids) loadedAfterEdits.add(id)
    }
    graph.observeNodeChanges({
      before: (node) => {
        const { id } = node
        const isKnown = created.has(id) || before.has(id)
        if (!isKnown && this.#isEdit()) before.set(id, copyDeep(node))
      },
      created: ({ id }) => {
        if (this.#isEdit()) created.add(id)
        else loaded([id])
      },
      loaded
    })
    const touch = (id: string | null) => {
      if (id && this.#isEdit()) this.#touched.add(id)
    }
    graph.onNodeEvents({
      created: ({ id }) => touch(id),
      loaded: () => undefined,
      updated: touch,
      reordered: touch,
      reparented: touch,
      // Nothing is written for a layer that is gone, but what held it is written again.
      deleted: (_id, parentId) => touch(parentId)
    })
  }

  #changedVariables(): Set<string> {
    const { variables } = this.graph
    const saved = this.settings.variables
    const ids = new Set([...variables.keys(), ...saved.keys()])
    return new Set([...ids].filter((id) => !isEqual(saved.get(id), variables.get(id))))
  }

  #hasOtherFonts(): boolean {
    const { fonts } = this.graph
    if (fonts.size !== this.#fonts.size) return true
    return [...fonts].some(([family, font]) => this.#fonts.get(family) !== font)
  }

  summary(): ArchiveChangeSummary {
    const { graph, settings } = this
    return {
      touched: this.#touched,
      resourceIds: this.#resourceIds,
      changedVariables: this.#changedVariables(),
      collectionsChanged:
        !isSameMap(settings.variableCollections, graph.variableCollections) ||
        !isSameMap(settings.activeMode, graph.activeMode),
      documentChanged:
        settings.documentColorSpace !== graph.documentColorSpace ||
        settings.thumbnailNodeId !== graph.thumbnailNodeId ||
        !isSameMap(settings.enabledLibraries, graph.enabledLibraries) ||
        this.#hasOtherFonts()
    }
  }
}

const trackers = new WeakMap<SceneGraph, ArchiveTracker>()

/** Takes the document as it is now for what its file holds. */
export function trackArchiveChanges(graph: SceneGraph): void {
  trackers.set(graph, new ArchiveTracker(graph))
}

export const archiveChanges = (graph: SceneGraph): ArchiveChangeSummary | undefined =>
  trackers.get(graph)?.summary()

export const archiveBaseline = (graph: SceneGraph): ArchiveBaseline | undefined =>
  trackers.get(graph)
