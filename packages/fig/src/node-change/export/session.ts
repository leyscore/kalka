import { effectiveFigmaRawNodeFields } from '#fig/source-metadata'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { NodeChange, StyleReference } from '@kalka/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'
import {
  resolvedEffectBindings,
  resolvedNumericBindings,
  resolvedPaintBindings,
  resolvedValueBindings,
  type ComponentPropertyDefinition,
  type PluginDataEntry,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { fractionalPosition, siblingOrderKeys } from '@kalka/scene-graph/order-keys'
import type { GUID } from '@kalka/scene-graph/primitives'

import { bytesToHex } from '../bytes'
import { variableAlias } from '../variable/export'
import { EMPTY_EXPORT_RUNTIME, type FigNodeChangeExportRuntime } from './runtime'

export type KiwiNodeChange = NodeChange & Record<string, unknown>

/** What the records of one file share, whichever layers they are written from. */
export interface SceneNodeToKiwiOptions {
  nodeIdToGuid?: Map<string, GUID>
  /** The GUIDs already given, as text, so no two layers get the same one. */
  assignedGuidValues?: Set<string>
  varIdToGuid?: Map<string, GUID>
  modeIdToGuid?: Map<string, GUID>
  /** GUIDs of what Figma names by GUID and Kalka by an ID of its own, such as properties. */
  propertyIdToGuid?: Map<string, GUID>
  /** The digests of the fonts at hand; text is written without its layout when absent. */
  fontDigestMap?: Map<string, Uint8Array>
  glyphBlobMap?: Map<string, number>
  blobIndexByHex?: Map<string, number>
  runtime?: FigNodeChangeExportRuntime
  componentPropertyDefinitionsById?: ReadonlyMap<string, ComponentPropertyDefinition>
  /**
   * Receives the content of instances' slots, which Figma keeps on the internal canvas: the
   * caller puts its roots there with `placeSlotContent`. Without it, slot content is left out.
   */
  slotContentRecords?: KiwiNodeChange[]
  /** Plugin data a node is written with instead of its own, by node ID. */
  pluginDataOverrides?: ReadonlyMap<string, PluginDataEntry[]>
  /**
   * When writing into the archive a document came from, the layer each of its GUIDs belongs to,
   * so a copy that kept its original's `source.id` gets a GUID of its own.
   */
  recordOwners?: ReadonlyMap<string, string>
  /** Positions the caller decided, by node ID, so siblings that did not move keep theirs. */
  orderKeys?: ReadonlyMap<string, string>
  /** False to write a layer's record alone, as when only some records change. */
  writeChildren?: boolean
}

export function parseGuidOrNull(value: string): GUID | null {
  return /^\d+:\d+$/.test(value) ? stringToGuid(value) : null
}

/** Every component property of the document by its ID. */
export function buildComponentPropIndex(
  graph: SceneGraph
): ReadonlyMap<string, ComponentPropertyDefinition> {
  const index = new Map<string, ComponentPropertyDefinition>()
  for (const { componentPropertyDefinitions } of graph.nodesSetting('componentPropertyDefinitions'))
    for (const definition of componentPropertyDefinitions)
      if (!index.has(definition.id)) index.set(definition.id, definition)
  return index
}

/** How layers name the document's shared styles, by the IDs they name them with. */
interface StyleNames {
  /** Styles from a library, which Figma finds by their key and keeps linked to it. */
  library: Map<string, StyleReference>
  /** The layers holding the document's own styles. */
  local: Map<string, string>
}

function styleNames(graph: SceneGraph): StyleNames {
  const names: StyleNames = { library: new Map(), local: new Map() }
  for (const style of graph.nodesSetting('sharedStyleType')) {
    const { id } = style.source
    if (style.sharedStyleType === null || !id) continue
    names.local.set(id, style.id)
    const { key, version } = effectiveFigmaRawNodeFields(style)
    if (typeof key !== 'string') continue
    const assetRef = typeof version === 'string' ? { key, version } : { key }
    names.library.set(id, { assetRef })
  }
  return names
}

/**
 * The interactions each export has written, by the property GUIDs all its records share, so the
 * interactions of a copied layer get GUIDs of their own.
 */
const interactionsWritten = new WeakMap<Map<string, GUID>, Set<string>>()

/**
 * The writing of a layer and those in it: where they go, and what each GUID, style and blob is.
 * The options hold what the records of one file share, so pass the same ones for all its layers.
 */
export class ExportSession {
  readonly digests: Map<string, Uint8Array> | undefined
  readonly glyphBlobs: Map<string, number>
  readonly runtime: FigNodeChangeExportRuntime
  readonly properties: ReadonlyMap<string, ComponentPropertyDefinition>
  readonly slotContent: KiwiNodeChange[] | undefined
  readonly alone: boolean
  readonly variableGuids: Map<string, GUID> | undefined
  readonly writtenInteractions: Set<string>
  /** Library variables' GUIDs by their key, with and without its version. */
  readonly libraryVariables = new Map<string, GUID>()

  private readonly nodeGuids: Map<string, GUID>
  private readonly taken: Set<string>
  private readonly modeGuids: Map<string, GUID> | undefined
  private readonly propertyGuids: Map<string, GUID>
  private readonly blobIndexes: Map<string, number>
  private readonly pluginData: ReadonlyMap<string, PluginDataEntry[]> | undefined
  private readonly owners: ReadonlyMap<string, string> | undefined
  private readonly positions: ReadonlyMap<string, string> | undefined
  private readonly childPositions = new Map<string, Map<string, string>>()
  private readonly resolved = new WeakMap<SceneNode, SceneNode>()
  private styles: StyleNames | undefined

  constructor(
    readonly graph: SceneGraph,
    readonly blobs: Uint8Array[],
    private readonly nextLocalId: { value: number },
    options: SceneNodeToKiwiOptions = {}
  ) {
    this.digests = options.fontDigestMap
    this.glyphBlobs = options.glyphBlobMap ?? new Map()
    this.runtime = options.runtime ?? EMPTY_EXPORT_RUNTIME
    this.properties = options.componentPropertyDefinitionsById ?? buildComponentPropIndex(graph)
    this.slotContent = options.slotContentRecords
    this.alone = options.writeChildren === false
    this.variableGuids = options.varIdToGuid
    this.nodeGuids = options.nodeIdToGuid ?? new Map()
    this.taken = options.assignedGuidValues ?? new Set()
    this.modeGuids = options.modeIdToGuid
    this.propertyGuids = options.propertyIdToGuid ?? new Map()
    this.blobIndexes = options.blobIndexByHex ?? new Map()
    this.pluginData = options.pluginDataOverrides
    this.owners = options.recordOwners
    this.positions = options.orderKeys

    const written = interactionsWritten.get(this.propertyGuids) ?? new Set<string>()
    interactionsWritten.set(this.propertyGuids, written)
    this.writtenInteractions = written

    if (this.variableGuids)
      for (const [id, { key, version }] of graph.variables) {
        if (!key) continue
        const guid = this.variableGuid(id)
        this.libraryVariables.set(key, guid)
        if (version) this.libraryVariables.set(`${key}@${version}`, guid)
      }
  }

  /** A GUID no record has. */
  newGuid(): GUID {
    let guid: GUID
    do guid = { sessionID: 1, localID: this.nextLocalId.value++ }
    while (this.taken.has(guidToString(guid)))
    this.taken.add(guidToString(guid))
    return guid
  }

  /**
   * The GUID of a layer's record: the one its file gave it, unless another layer has that one,
   * as copies and layers of merged files do. Undefined when the document has no such layer.
   */
  nodeGuid(id: string): GUID | undefined {
    const node = this.graph.getNode(id)
    if (!node) return undefined
    const known = this.nodeGuids.get(id)
    if (known) return known
    const sourceId = node.source.id ?? ''
    const own = !this.owners || this.owners.get(sourceId) === id
    const saved = own ? parseGuidOrNull(sourceId) : null
    const guid = saved && !this.taken.has(guidToString(saved)) ? saved : this.newGuid()
    this.taken.add(guidToString(guid))
    this.nodeGuids.set(id, guid)
    return guid
  }

  /** The GUID an instance finds a layer of its component by: its override key, when it has one. */
  overrideGuid(id: string): GUID | undefined {
    const key = this.graph.getNode(id)?.overrideKey
    return (key ? parseGuidOrNull(key) : null) ?? this.nodeGuid(id)
  }

  /** The one GUID all records name a component property, or a grid's track, with. */
  propertyGuid(id: string): GUID {
    const known = this.propertyGuids.get(id) ?? parseGuidOrNull(id)
    if (known) return known
    const guid = this.newGuid()
    this.propertyGuids.set(id, guid)
    return guid
  }

  variableGuid(id: string): GUID {
    return this.variableGuids?.get(id) ?? stringToGuid(id)
  }

  collectionGuid(id: string): GUID | undefined {
    return this.variableGuids?.get(id) ?? parseGuidOrNull(id) ?? undefined
  }

  modeGuid(id: string): GUID | undefined {
    return this.modeGuids?.get(id) ?? parseGuidOrNull(id) ?? undefined
  }

  variableAlias(id: string) {
    return variableAlias(this.graph, id, this.variableGuids)
  }

  /**
   * How a layer names a shared style. Styles made in Kalka, or brought by tokens or a paste, have
   * IDs that spell no GUID: only the GUIDs of their records can name them.
   */
  style(id: string): StyleReference {
    this.styles ??= styleNames(this.graph)
    const library = this.styles.library.get(id)
    if (library) return library
    const written = this.nodeGuids.get(this.styles.local.get(id) ?? id) ?? this.nodeGuids.get(id)
    return { guid: written ?? stringToGuid(id) }
  }

  /** The index of a blob that came with the file, which is written once however often it is used. */
  savedBlob(bytes: Uint8Array): number {
    const content = bytesToHex(bytes)
    let index = this.blobIndexes.get(content)
    if (index === undefined) {
      index = this.addBlob(bytes)
      this.blobIndexes.set(content, index)
    }
    return index
  }

  addBlob(bytes: Uint8Array): number {
    return this.blobs.push(bytes) - 1
  }

  /**
   * A layer with what its variables resolve to, since that is what Figma draws until something
   * changes. A layer without a mode of its own is in its collection's default: Figma opens a file
   * in that one, whichever the editor shows. Overrides ask for one layer once per field, and
   * nothing changes while a file is written.
   */
  resolve(node: SceneNode): SceneNode {
    const known = this.resolved.get(node)
    if (known) return known
    const values: Partial<SceneNode> = {}
    for (const resolveBindings of [
      resolvedNumericBindings,
      resolvedPaintBindings,
      resolvedEffectBindings,
      resolvedValueBindings
    ])
      Object.assign(values, resolveBindings(this.graph, node, 'default'))
    const resolved = isEmptyObject(values) ? node : { ...node, ...values }
    this.resolved.set(node, resolved)
    return resolved
  }

  /** A copy of a layer that writing may add plugin data to: the document itself is only read. */
  copyToWrite(source: SceneNode): SceneNode {
    const node = this.resolve(source)
    return { ...node, pluginData: this.pluginData?.get(source.id) ?? node.pluginData }
  }

  /**
   * Where a layer stands among its siblings. The keys its file gave them are kept as long as they
   * still put them in order. A page's own layers are numbered instead: styles and variables join
   * them on the internal page from elsewhere, and would get keys the saved ones already have.
   */
  position({ id, parentId }: SceneNode, index: number): string {
    const decided = this.positions?.get(id)
    if (decided) return decided
    const parent = parentId ? this.graph.getNode(parentId) : undefined
    if (!parent || parent.type === 'CANVAS') return fractionalPosition(index)
    let positions = this.childPositions.get(parent.id)
    if (!positions) {
      const siblings = this.graph.getChildren(parent.id).filter((child) => !child.internalOnly)
      const keys = siblingOrderKeys(siblings.map((sibling) => sibling.source.orderKey))
      positions = new Map(siblings.map((sibling, at) => [sibling.id, keys[at]]))
      this.childPositions.set(parent.id, positions)
    }
    return positions.get(id) ?? fractionalPosition(index)
  }
}
