import { writtenPagesOf, type FigArchiveRecordInfo, type WrittenPage } from '@kalka/fig'
import {
  buildComponentPropIndex,
  exportCanvasGuides,
  exportPageSettings,
  importCanvasGuides,
  mergePluginData,
  type FigNodeChangeExportRuntime
} from '@kalka/fig/node-change'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'
import {
  INTERNAL_PAGE_NAME,
  KALKA_PLUGIN_DATA,
  ownsSlotContent,
  readBehaviour,
  renameBehaviourProperties,
  withBehaviour,
  type PluginDataEntry,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { fractionalPosition } from '@kalka/scene-graph/order-keys'
import type { GUID } from '@kalka/scene-graph/primitives'

import { CANVAS_BG_COLOR } from '#core/constants/canvas'
import { applyDocumentPluginData } from '#core/io/formats/fig/document-metadata'
import { FigIdentities } from '#core/io/formats/fig/identities'
import {
  makeCanvasNodeChange,
  makeDocumentNodeChange,
  ExportSession,
  writeLayer,
  settleFontDigestMap,
  type SceneNodeToKiwiOptions
} from '#core/kiwi/fig/node-change/serialize'

export type FigRecord = NodeChange & Record<string, unknown>

/** A page's record, or that of the hidden page Figma keeps styles, variables and slots on. */
export interface FigCanvas {
  /** Null for a hidden page the document does not have, which this write adds. */
  pageId: string | null
  guid: GUID
  record: FigRecord
  hidden: boolean
}

/** The archive a write adds its records to, when it does not write a whole file. */
export interface FigArchiveTarget {
  info: FigArchiveRecordInfo
  /** The layer each of its records became, by GUID; only that layer writes the record. */
  recordOwners: ReadonlyMap<string, string>
  /** Its variables, collections and modes, which keep their GUIDs. */
  resourceIds?: ReadonlySet<string>
}

const DOCUMENT_GUID: Readonly<GUID> = { sessionID: 0, localID: 0 }

/** Turns a document's pages and layers into the records of a `.fig`. */
export class FigRecordWriter {
  readonly documentRecord: FigRecord
  readonly canvases: FigCanvas[] = []
  /** The hidden page's canvas, once something needs one. */
  readonly hiddenCanvas: FigCanvas | undefined
  /** Content instances put in their slots, which goes on the hidden canvas after its layers. */
  readonly slotContent: FigRecord[] = []
  /** What the records refer to by index: vector outlines, glyphs and images' bytes. */
  readonly blobs: Uint8Array[]
  readonly ids: FigIdentities
  readonly #layerOptions: SceneNodeToKiwiOptions

  private constructor(
    readonly graph: SceneGraph,
    runtime: FigNodeChangeExportRuntime,
    fontDigestMap: Map<string, Uint8Array>,
    archive: FigArchiveTarget | undefined
  ) {
    // New blobs are numbered after the archive's, which are not loaded.
    this.blobs = Array.from({ length: archive?.info.blobCount ?? 0 }, () => new Uint8Array())
    const saved = new Set(archive?.resourceIds && archive.info.recordIds)
    this.ids = new FigIdentities(graph, {
      firstLocalId: Math.max(2, archive?.info.nextLocalId ?? 0),
      // On a page not loaded yet, another record may already have a new variable's ID.
      isReserved: (id) => saved.has(id) && !archive?.resourceIds?.has(id)
    })
    this.ids.take(DOCUMENT_GUID)
    for (const [index, page] of graph.getPages(true).entries()) this.addPage(page, index)
    this.hiddenCanvas = this.canvases.findLast((canvas) => canvas.hidden)
    if (!this.hiddenCanvas && needsHiddenPage(graph)) this.hiddenCanvas = this.addHiddenPage()

    // Before anything new is named, so that nothing takes a GUID the archive uses.
    for (const [guid, id] of archive?.recordOwners ?? [])
      if (!this.ids.layers.has(id) && graph.hasNode(id))
        this.ids.assignLayer(id, stringToGuid(guid))
    this.ids.assignVariables()
    this.ids.assignComponentProperties()
    this.ids.assignOwnLayers()

    this.documentRecord = this.writeDocument()
    this.#layerOptions = {
      runtime,
      fontDigestMap,
      nodeIdToGuid: this.ids.layers,
      assignedGuidValues: this.ids.taken,
      varIdToGuid: this.ids.variables,
      modeIdToGuid: this.ids.modes,
      propertyIdToGuid: this.ids.componentProperties,
      glyphBlobMap: new Map(),
      blobIndexByHex: new Map(),
      componentPropertyDefinitionsById: buildComponentPropIndex(graph),
      pluginDataOverrides: this.renamedBehaviours(),
      recordOwners: archive?.recordOwners,
      slotContentRecords: this.slotContent
    }
  }

  /**
   * Waits for the fonts' digests, then reads the document without waiting again, so that every
   * record comes from the same state of it and every font it names has its digest.
   */
  static async create(
    graph: SceneGraph,
    runtime: FigNodeChangeExportRuntime,
    archive?: FigArchiveTarget
  ): Promise<FigRecordWriter> {
    return new FigRecordWriter(graph, runtime, await settleFontDigestMap(graph), archive)
  }

  /** A layer's record and those under it, as child number `index` of `parent`. */
  layer(
    node: SceneNode,
    parent: GUID,
    index: number,
    options?: Pick<SceneNodeToKiwiOptions, 'orderKeys' | 'writeChildren'>
  ): FigRecord[] {
    const { graph, blobs, ids } = this
    const all = { ...this.#layerOptions, ...options }
    return writeLayer(new ExportSession(graph, blobs, ids.nextLocalId, all), node, parent, index)
  }

  /** The code of the pages written as HTML, by the GUIDs their layers are written under. */
  writtenPages(): WrittenPage[] {
    const { graph, ids } = this
    return writtenPagesOf(graph, (id) => {
      const node = graph.getNode(id)
      const guid = node && ids.written(node)
      return guid ? guidToString(guid) : undefined
    })
  }

  private addPage(page: SceneNode, index: number): void {
    const { rawNodeFields: raw } = page.source.fig
    const guid = this.ids.assignPage(page)
    const position = page.source.orderKey ?? fractionalPosition(index)
    const record: FigRecord = makeCanvasNodeChange(
      guid,
      { parent: DOCUMENT_GUID, position: position },
      {
        name: page.name,
        backgroundOpacity: 1,
        backgroundColor: { ...CANVAS_BG_COLOR },
        backgroundEnabled: true
      }
    )
    for (const field of ['backgroundColor', 'backgroundPaints'] as const)
      if (field in raw) Object.assign(record, { [field]: structuredClone(raw[field]) })
    if (page.source.id) keepReadFields(page, record)
    exportPageSettings(page, record)
    if (page.pluginData.length > 0) record.pluginData = mergePluginData(page.pluginData)
    if (page.internalOnly) record.internalOnly = true
    this.canvases.push({ pageId: page.id, guid, record, hidden: page.internalOnly })
  }

  private addHiddenPage(): FigCanvas {
    const guid = this.ids.mint()
    const position = fractionalPosition(this.canvases.length)
    const extra = { internalOnly: true }
    const record = makeCanvasNodeChange(
      guid,
      { parent: DOCUMENT_GUID, position: position },
      { name: INTERNAL_PAGE_NAME, ...extra }
    )
    const canvas = { pageId: null, guid, record, hidden: true }
    this.canvases.push(canvas)
    return canvas
  }

  private writeDocument(): FigRecord {
    const { graph, ids } = this
    const record = makeDocumentNodeChange({ ...DOCUMENT_GUID }, graph.documentColorSpace)
    Object.assign(record, graph.getNode(graph.rootId)?.source.fig.rawNodeFields)
    applyDocumentPluginData(record, graph)
    // What Figma calls "Set as thumbnail".
    const thumbnail = graph.thumbnailNodeId ? graph.getNode(graph.thumbnailNodeId) : undefined
    const nodeID = thumbnail && ids.written(thumbnail)
    if (nodeID) record.thumbnailInfo = { nodeID }
    return record
  }

  /**
   * Behaviours name the component properties they drive, whose IDs this write changes. Only the
   * records get the new names; the document keeps its own.
   */
  private renamedBehaviours(): Map<string, PluginDataEntry[]> {
    const properties = this.ids.componentProperties
    const renamed = new Map<string, PluginDataEntry[]>()
    // Most layers of a file made in Kalka have plugin data, few of them a behaviour.
    for (const id of this.graph.nodeIdsHolding('pluginData', KALKA_PLUGIN_DATA.behaviour.key)) {
      const node = this.graph.getNode(id)
      const behaviour = node && readBehaviour(node)
      if (!behaviour) continue
      const written = renameBehaviourProperties(behaviour, (id) => {
        const guid = properties.get(id)
        return guid ? guidToString(guid) : id
      })
      renamed.set(node.id, withBehaviour(node, written))
    }
    return renamed
  }
}

/** Whether the document has anything Figma keeps on its hidden page. */
function needsHiddenPage(graph: SceneGraph): boolean {
  return (
    graph.variableCollections.size > 0 ||
    graph.nodesSetting('sharedStyleType').length > 0 ||
    graph.nodesSetting('componentPropertyReferences').some((frame) => ownsSlotContent(graph, frame))
  )
}

/** Writes a page read from a file with the fields its record had, down to how they were spelled. */
function keepReadFields(page: SceneNode, record: FigRecord): void {
  const { pageType, guides, strokeJoin, strokeWeight } = page.source.fig.rawNodeFields
  if (pageType === undefined) delete record.pageType
  if (typeof strokeJoin === 'string') record.strokeJoin = strokeJoin
  if (typeof strokeWeight === 'number') record.strokeWeight = strokeWeight
  if (page.guides.length === 0) return
  const unchanged =
    Array.isArray(guides) &&
    JSON.stringify(importCanvasGuides(guides)) === JSON.stringify(page.guides)
  record.guides = unchanged ? structuredClone(guides) : exportCanvasGuides(page.guides)
}
