import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { FIGMA_INTER_VERSION, generateId, KALKA_PLUGIN_DATA, SceneGraph } from '@kalka/scene-graph'

import type { InterpretInstanceOptions } from '../instance-overrides/occurrence/types'
import type { MaterializedComponentOccurrence } from '../instance-overrides/source-children'
import { annotationCategoriesOf } from '../node-change/handoff-categories'
import { readNodeChangePluginData } from '../node-change/plugin-data'
import type { BindingReferenceDiagnostic } from './bindings/references'
import {
  checkpointComponent,
  restoreComponentCheckpoint,
  type ComponentCheckpoint
} from './component/checkpoint'
import { applyDocumentMetadata } from './metadata'
import type { createDocumentReader } from './read'
import { materializeVariableResources } from './variables'

export type DocumentReader = ReturnType<typeof createDocumentReader>

export interface DocumentAssemblyOptions extends InterpretInstanceOptions {
  /** The pages to read, with the components they use; all of them by default. */
  pageIds?: ReadonlySet<string>
  images?: ReadonlyMap<string, Uint8Array>
  /** Called with each style or other resource that a document here has no place for. */
  onUnsupportedResource?: (resource: NodeChange) => void
  /** Called with each variable a layer names that the file does not have; without it, they throw. */
  onUnresolvedBinding?: (diagnostic: BindingReferenceDiagnostic) => void
}

/** A document being built from a file, and which of its layers each record became. */
export interface AssemblyState {
  graph: SceneGraph
  /** The number of the next id given to a layer that has no record. */
  nextImportedId: number
  /** The GUIDs of all the file's records, loaded or not, which no other layer may take. */
  recordIds: ReadonlySet<string>
  /** The layer of each record read so far. */
  sources: Map<string, string>
  /** The components built, by their record, to build and sync instances with. */
  components: Map<string, MaterializedComponentOccurrence>
  componentIds: Map<string, string>
  /** The layers in instances whose size Figma saved, which layout leaves as it is. */
  savedSizeNodes: Set<string>
  /** The type of each component property, by the id of its definition. */
  definitionTypes?: Map<string, string>
  /**
   * The file's annotation categories, when Figma wrote it: its annotations, measurements and dev
   * statuses are then read from its records. Null for a file from Kalka, which saves its own.
   */
  handoffCategories?: ReturnType<typeof annotationCategoriesOf> | null
  /** The key the file orders a layer by, for the ones read packed, which the graph lacks. */
  savedOrderKey?: (id: string) => string | null
}

/**
 * An id for a layer without a record, such as one an instance shows. It counts from one, so the
 * same file gives the same ids each time, and passes over the GUIDs of layers not loaded yet.
 */
export function mintImportedId(state: Pick<AssemblyState, 'nextImportedId' | 'recordIds'>): string {
  for (;;) {
    const id = `0:${state.nextImportedId++}`
    if (!state.recordIds.has(id)) return id
  }
}

/**
 * A graph whose root and first page have these ids. It keeps the function that makes its ids for
 * good, and with it all this scope holds, so nothing of the file may be in reach here.
 */
function graphStartingWith(rootId: string, pageId: string): SceneGraph {
  const given = [rootId, pageId]
  return new SceneGraph(() => given.shift() ?? generateId())
}

/** A new document with all that is not on its pages: its variables, images and settings. */
export function startAssembly(
  { documentRecord: document, recordIds, resources }: DocumentReader,
  { images = new Map(), onUnsupportedResource }: DocumentAssemblyOptions
): AssemblyState {
  const counter = { nextImportedId: 1, recordIds }
  const kalkaId = document && readNodeChangePluginData(document, KALKA_PLUGIN_DATA.documentId)
  // Figma gives every document the same GUID. Kalka saves the id its document had next to it.
  const guid = document?.guid && guidToString(document.guid)
  const savedId = kalkaId && !recordIds.has(kalkaId) ? kalkaId : guid
  const graph = graphStartingWith(savedId ?? mintImportedId(counter), mintImportedId(counter))
  const state: AssemblyState = {
    graph,
    ...counter,
    sources: new Map(),
    components: new Map(),
    componentIds: new Map(),
    savedSizeNodes: new Set(),
    handoffCategories: document && !kalkaId ? annotationCategoriesOf(document) : null
  }
  // The Inter that Figma measures text with, which what is pasted from it keeps too.
  graph.interVersion = FIGMA_INTER_VERSION
  applyDocumentMetadata(graph, document)
  for (const [hash, bytes] of images) graph.images.set(hash, bytes.slice())
  graph.applyImportedStateDuring(
    () => materializeVariableResources(graph, resources, onUnsupportedResource),
    () => mintImportedId(state)
  )
  for (const { id } of graph.getPages()) graph.deleteNode(id)
  return state
}

/** All it takes to go on loading a file in another session, next to its graph. */
export interface FigSessionCheckpoint {
  /** Where ids go on from, past those of layers deleted since. Missing from older checkpoints. */
  nextImportedId?: number
  sources: Array<[string, string]>
  componentIds: Array<[string, string]>
  components: Array<[string, ComponentCheckpoint]>
  savedSizeNodeIds: string[]
  loadedPageIds: string[]
  /** The top-level layers loaded of pages that are not loaded whole. */
  loadedLayerIds?: string[]
}

export interface FigSessionResume {
  graph: SceneGraph
  checkpoint: FigSessionCheckpoint
}

/** The part of a checkpoint that says what was built. */
export function checkpointAssembly(
  state: AssemblyState
): Omit<FigSessionCheckpoint, 'loadedPageIds' | 'loadedLayerIds'> {
  const components = [...state.components].map(([id, component]): [string, ComponentCheckpoint] => [
    id,
    checkpointComponent(component)
  ])
  return {
    nextImportedId: state.nextImportedId,
    sources: [...state.sources],
    componentIds: [...state.componentIds],
    components,
    savedSizeNodeIds: [...state.savedSizeNodes]
  }
}

/** The number after the highest one an import gave to anything in the graph. */
function numberAfterImportedIds(graph: SceneGraph): number {
  const collections = [...graph.variableCollections.values()]
  const ids = [
    ...graph.nodeIds(),
    ...graph.variables.keys(),
    ...graph.variableCollections.keys(),
    ...collections.flatMap(({ modes }) => modes.map(({ modeId }) => modeId))
  ]
  // The root and the first page had the first two.
  return ids.reduce((next, id) => {
    const number = /^0:(\d+)$/.exec(id)?.[1]
    return number ? Math.max(next, Number(number) + 1) : next
  }, 3)
}

export function resumeAssembly(
  { graph, checkpoint }: FigSessionResume,
  reader: DocumentReader,
  options: InterpretInstanceOptions
): AssemblyState {
  // A component deleted since is left out: it is built again if a page still to load shows it.
  const present = checkpoint.components.filter(([, { rootId }]) => graph.getNode(rootId))
  return {
    graph,
    nextImportedId: checkpoint.nextImportedId ?? numberAfterImportedIds(graph),
    recordIds: reader.recordIds,
    sources: new Map(checkpoint.sources),
    components: new Map(
      present.map(([id, saved]) => [
        id,
        restoreComponentCheckpoint(graph, reader.readComponent(id, options), saved)
      ])
    ),
    componentIds: new Map(checkpoint.componentIds),
    savedSizeNodes: new Set(checkpoint.savedSizeNodeIds)
  }
}
