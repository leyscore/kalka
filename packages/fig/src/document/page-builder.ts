import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneGraph, SceneNode, Size } from '@kalka/scene-graph'

import {
  createEditedInstanceFinder,
  reconcileLiveComponentEdits,
  syncSourceLayers
} from '../instance-overrides/live-component-edits'
import {
  materializeInstance,
  type MaterializedInstance
} from '../instance-overrides/materialize-instance'
import type { InstanceOccurrence } from '../instance-overrides/occurrence/types'
import {
  linkInstanceSourceChildren,
  mapInstanceSourceChildren,
  mapMaterializedComponentNodes,
  reconcileOccurrenceStructure,
  type MaterializedComponentOccurrence
} from '../instance-overrides/source-children'
import { convertNodeChange } from '../node-change'
import { applyGridAnchors, gridCell } from '../node-change/grid'
import { importHandoffRecords } from '../node-change/handoff'
import { embeddedImages } from '../node-change/images'
import { importLegacyFlowStarts } from '../node-change/prototype'
import {
  mintImportedId,
  type AssemblyState,
  type DocumentAssemblyOptions,
  type DocumentReader
} from './assembly'
import { applyDocumentLayoutBindings } from './bindings/layout'
import { applyDocumentPaintBindings } from './bindings/paint'
import { applyDocumentValueBindings } from './bindings/values'
import { linkComponentPropertyValues, resolveVariantPropertyValues } from './component/values'
import type { ComponentConstruction } from './components'
import { mergeSavedOrder } from './saved-order'

/** Pages as the file has them, and the components to build before their instances. */
export interface PageContent {
  pages: InstanceOccurrence[]
  components: ComponentConstruction[]
}

export function readPages(reader: DocumentReader, options: DocumentAssemblyOptions): PageContent {
  for (const diagnostic of reader.bindingDiagnostics) {
    const { sourceId, field } = diagnostic
    if (!options.onUnresolvedBinding) throw new Error(`Unresolved binding ${sourceId}: ${field}`)
    options.onUnresolvedBinding(diagnostic)
  }
  const pages = reader.pages.map(({ id }) => reader.readPage(id, options))
  return { pages, components: reader.planComponents(pages, options) }
}

export interface PageBuildOptions {
  blobs: Uint8Array[]
  /** Whether someone may have edited the document since it opened, which new instances follow. */
  isEdited?: boolean
}

/** Adds what was read from a file to its document. What the document has already stays. */
export function buildPages(
  state: AssemblyState,
  content: PageContent,
  options: PageBuildOptions
): AssemblyState {
  const { graph } = state
  graph.applyImportedStateDuring(
    () => {
      // A page comes in many small loads, so what each adds is noted as it is made: looking for
      // it afterwards would go through the whole document each time.
      const added = new Set<string>()
      const stop = graph.observeNodeChanges({
        before: () => undefined,
        created: ({ id }) => added.add(id)
      })
      try {
        new PageBuilder(state, options, added).build(content)
      } finally {
        stop()
      }
    },
    () => mintImportedId(state)
  )
  return state
}

/**
 * Goes through a layer and those in it that have a record of their own, from the top down. What
 * an instance shows has none. `visit` gives false to go no further into a layer.
 */
function visitRecords(
  layer: InstanceOccurrence,
  visit: (layer: InstanceOccurrence, parent?: InstanceOccurrence) => boolean | undefined,
  parent?: InstanceOccurrence
): void {
  if (visit(layer, parent) === false || layer.mainComponentId !== null) return
  for (const child of layer.children) visitRecords(child, visit, layer)
}

const isComponent = ({ properties }: InstanceOccurrence): boolean => properties.type === 'SYMBOL'

/** One load of some pages into a document. */
class PageBuilder {
  private readonly graph: SceneGraph
  /** What layers in instances were scaled by, which bindings to numbers scale by too. */
  private readonly scales = new Map<string, number>()
  /** The size Figma saved for each new layer in an instance. */
  private readonly savedSizes = new Map<string, Size>()
  /** The new instances that show a component edited since the file opened. */
  private readonly outdated = new Set<string>()
  private readonly findOutdated: ReturnType<typeof createEditedInstanceFinder>

  constructor(
    private readonly state: AssemblyState,
    private readonly options: PageBuildOptions,
    /** The layers this load has added so far. */
    private readonly added: ReadonlySet<string>
  ) {
    this.graph = state.graph
    this.findOutdated = createEditedInstanceFinder(state.graph, state.components)
  }

  build({ pages, components }: PageContent): void {
    for (const layer of [...pages, ...components.map(({ occurrence }) => occurrence)])
      this.addImages(layer)
    const deleted = this.forgetDeleted(components)
    for (const page of pages) this.addLayers(page, this.graph.rootId)
    for (const component of components)
      if (!this.state.components.has(component.sourceId)) this.buildComponent(component)
    for (const page of pages) this.addInstances(page)
    this.followEdits()
    this.finish(pages)
    this.deleteAgain(deleted)
  }

  /** The layer a record became, unless it is gone. */
  private layerOf({ sourceId }: InstanceOccurrence): SceneNode | undefined {
    const id = this.state.sources.get(sourceId)
    return id === undefined ? undefined : this.graph.getNode(id)
  }

  /** The images a copy from Figma carries in its blobs, by the name its paints use. */
  private addImages(root: InstanceOccurrence): void {
    const { images } = this.graph
    const records: NodeChange[] = []
    const collect = ({ properties, children }: InstanceOccurrence): void => {
      records.push(properties)
      children.forEach(collect)
    }
    collect(root)
    for (const [name, bytes] of embeddedImages(records, this.options.blobs))
      if (!images.has(name)) images.set(name, bytes.slice())
  }

  /**
   * Has the components someone deleted built again, for the instances of them that the file has
   * on these pages. They go once those are built, see `deleteAgain`.
   */
  private forgetDeleted(needed: readonly ComponentConstruction[]): string[] {
    const { components, componentIds } = this.state
    const deleted = needed
      .map(({ sourceId }) => sourceId)
      .filter((sourceId) => {
        const id = componentIds.get(sourceId)
        return id !== undefined && !this.graph.hasNode(id)
      })
    for (const sourceId of deleted) components.delete(sourceId)
    return deleted
  }

  /** Adds the layers of a record and of those in it, without the instances. */
  private addLayers(root: InstanceOccurrence, parentId: string): void {
    const { sources, componentIds } = this.state
    visitRecords(root, (layer, parent) => {
      const { sourceId, properties, mainComponentId } = layer
      if (mainComponentId !== null || sources.has(sourceId)) return
      const { nodeType, props } = convertNodeChange(properties, this.options.blobs)
      if (nodeType === 'DOCUMENT' || nodeType === 'VARIABLE')
        throw new Error(`Unsupported scene type ${nodeType}`)
      const into = (parent && sources.get(parent.sourceId)) ?? parentId
      const id = this.freeRecordId(layer)
      const node = id
        ? this.graph.createNodeWithId(id, nodeType, into, props)
        : this.graph.createNode(nodeType, into, props)
      sources.set(sourceId, node.id)
      if (nodeType === 'COMPONENT') componentIds.set(sourceId, node.id)
    })
  }

  /** The GUID of a record for its layer. A file may repeat a record, and only the first has it. */
  private readonly freeRecordId = ({ sourceId }: InstanceOccurrence): string | undefined =>
    this.graph.isEntityIdTaken(sourceId) ? undefined : sourceId

  private buildComponent(construction: ComponentConstruction): void {
    const { sourceId, occurrence, parentSourceId, pageSourceId } = construction
    const { components, componentIds, sources } = this.state
    const isInSlot = !sources.has(parentSourceId)
    const parent = sources.get(isInSlot ? pageSourceId : parentSourceId)
    if (!parent) throw new Error(`Unmaterialized component parent ${parentSourceId}`)
    const parentId = this.graph.hasNode(parent) ? parent : this.graph.rootId
    if (isInSlot) this.addSlotComponent(occurrence, parentId)
    if (this.options.isEdited) reconcileOccurrenceStructure(occurrence, this.graph, components)

    // A component in this one is built already, as this one shows it or has it: its layers stay.
    const existingNodes = new Map<InstanceOccurrence, SceneNode>()
    const inner = new Map<InstanceOccurrence, MaterializedComponentOccurrence>()
    visitRecords(occurrence, (layer) => {
      const node = this.layerOf(layer)
      if (!node) return true
      existingNodes.set(layer, node)
      const built = isComponent(layer) ? components.get(layer.sourceId) : undefined
      if (built) inner.set(layer, built)
      return built === undefined
    })
    const built = this.materialize(occurrence, parentId, existingNodes)
    const { root, nodes: own } = built
    const nodes = new Map(own)
    for (const [layer, component] of inner)
      mapMaterializedComponentNodes(layer, component).forEach((node, each) => nodes.set(each, node))

    const materialized = { root, nodes }
    linkInstanceSourceChildren(occurrence, materialized, components)
    this.takeEdits(occurrence, built)
    components.set(sourceId, { occurrence, materialized })
    componentIds.set(sourceId, root.id)
    sources.set(sourceId, root.id)
  }

  /**
   * Adds a component someone keeps in a slot. The slot is no layer, only what instances show in
   * it is, so the component goes on the page. Components in it were built before it, also on the
   * page as they had no parent yet, and now move into it.
   */
  private addSlotComponent(component: InstanceOccurrence, pageId: string): void {
    const { graph } = this
    this.addLayers(component, pageId)
    visitRecords(component, (layer, parent) => {
      const node = this.layerOf(layer)
      const parentId = parent && this.state.sources.get(parent.sourceId)
      if (parentId && node?.type === 'COMPONENT' && node.parentId === pageId)
        graph.insertChildAt(node.id, parentId, graph.getChildren(parentId).length)
    })
  }

  private materialize(
    layer: InstanceOccurrence,
    parentId: string,
    existingNodes?: ReadonlyMap<InstanceOccurrence, SceneNode>
  ): MaterializedInstance {
    const { components, componentIds, savedSizeNodes } = this.state
    const built = materializeInstance(this.graph, parentId, layer, componentIds, {
      blobs: this.options.blobs,
      sourceChildren: mapInstanceSourceChildren(layer, components),
      existingNodes,
      recordId: this.freeRecordId
    })
    built.nodes.forEach(({ id, width, height }, { derivedSize, layoutScale }) => {
      if (layoutScale !== undefined) this.scales.set(id, layoutScale)
      if (!derivedSize) return
      savedSizeNodes.add(id)
      this.savedSizes.set(id, { width, height })
    })
    return built
  }

  /** Gives layers just added what was edited in the components they show since the file opened. */
  private takeEdits(root: InstanceOccurrence, added: MaterializedInstance): void {
    if (!this.options.isEdited) return
    reconcileLiveComponentEdits(this.graph, added)
    for (const id of this.findOutdated(root, added)) this.outdated.add(id)
  }

  /** Adds the instances in a layer and in those it holds, and puts its children in order. */
  private addInstances(container: InstanceOccurrence): void {
    const { graph, state } = this
    const { sources, components } = state
    const parentId = sources.get(container.sourceId)
    if (!parentId) throw new Error(`Missing source container ${container.sourceId}`)
    for (const child of container.children) {
      if (this.options.isEdited) reconcileOccurrenceStructure(child, graph, components)
      if (child.mainComponentId === null) {
        if (!isComponent(child)) this.addInstances(child)
      } else if (!sources.has(child.sourceId)) {
        const instance = this.materialize(child, parentId)
        linkInstanceSourceChildren(child, instance, components)
        this.takeEdits(child, instance)
        sources.set(child.sourceId, instance.root.id)
      }
    }
    const saved = container.children.map(({ sourceId }) => {
      const id = sources.get(sourceId)
      if (!id) throw new Error(`Missing assembled child ${sourceId}`)
      return id
    })
    const parent = graph.getNode(parentId)
    if (!parent) return
    // Someone may have moved a layer elsewhere since, where it stays.
    const present = saved.filter((id) => graph.getNode(id)?.parentId === parentId)
    const childIds = mergeSavedOrder(graph, parent.childIds, present, {
      isNew: (id) => this.added.has(id),
      keyOfMissing: state.savedOrderKey
    })
    graph.setNodeFieldsRaw(parentId, { childIds })
  }

  /**
   * Gives new instances what was edited in their components since the file opened. Those added
   * before had it as it was edited, and keep the sizes Figma saved for them.
   */
  private followEdits(): void {
    const { graph } = this
    for (const id of this.outdated) graph.syncInstance(id)
    if (this.outdated.size === 0) return
    // That also gave them their component's sizes, such as for a layer that fills an instance
    // of another size. Only a size that was edited is right to take.
    graph.preserveSourceMetadataDuring(() => {
      for (const [id, { width, height }] of this.savedSizes) {
        const node = graph.getNode(id)
        if (!node || (node.width === width && node.height === height)) continue
        const isEdited = (side: keyof Size) =>
          syncSourceLayers(graph, node).some(({ source }) => source.editedFields.includes(side))
        const size: Partial<Size> = {}
        if (node.width !== width && !isEdited('width')) size.width = width
        if (node.height !== height && !isEdited('height')) size.height = height
        if (Object.keys(size).length > 0) graph.updateNode(id, size)
      }
    })
  }

  /** Works out what the new layers have through others: variables, properties, grid cells. */
  private finish(pages: InstanceOccurrence[]): void {
    const { graph, state } = this
    const { sources, savedSizeNodes, handoffCategories } = state
    const layers = [...this.added].flatMap((id) => graph.getNode(id) ?? [])
    // Loads add to these types. The first finds those of the layers the document has by then.
    state.definitionTypes ??= new Map(
      [...graph.nodesSetting('componentPropertyDefinitions')].flatMap((node) =>
        node.componentPropertyDefinitions.map(({ id, type }): [string, string] => [id, type])
      )
    )
    linkComponentPropertyValues(graph, sources, layers, state.definitionTypes)
    graph.preserveSourceMetadataDuring(() => {
      resolveVariantPropertyValues(graph, layers)
      applyDocumentLayoutBindings(graph, savedSizeNodes, layers, this.scales)
      applyDocumentPaintBindings(graph, layers)
      applyDocumentValueBindings(graph, layers)
      applyGridAnchors(graph, layers)
      for (const page of pages) this.placeInGrids(page)
    })
    if (handoffCategories) importHandoffRecords(graph, pages, sources, handoffCategories)
    importLegacyFlowStarts(graph, pages, sources)
  }

  /** Puts new components and instances in their grid cells, which other layers read themselves. */
  private placeInGrids(page: InstanceOccurrence): void {
    visitRecords(page, (layer, parent) => {
      if (!parent || (layer.mainComponentId === null && !isComponent(layer))) return true
      const node = this.layerOf(layer)
      if (node && this.added.has(node.id) && this.layerOf(parent)?.layoutMode === 'GRID') {
        const gridPosition = gridCell(parent.properties, layer.properties)
        if (gridPosition) this.graph.updateNode(node.id, { gridPosition })
      }
      return false
    })
  }

  /** Deletes the components of `forgetDeleted`, but for those that came back in another one. */
  private deleteAgain(sourceIds: readonly string[]): void {
    const { components, componentIds } = this.state
    for (const sourceId of sourceIds) {
      const id = componentIds.get(sourceId)
      if (!id || this.isInComponent(id)) continue
      this.graph.deleteNode(id)
      components.delete(sourceId)
    }
  }

  private isInComponent(id: string): boolean {
    let layer = this.graph.getNode(id)
    while (layer?.parentId) {
      layer = this.graph.getNode(layer.parentId)
      if (layer?.type === 'COMPONENT') return true
    }
    return false
  }
}
