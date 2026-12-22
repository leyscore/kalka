/* eslint-disable max-lines -- SceneGraph exposes a stable facade over domain modules */
export { clearTextPicture, lockNodeWrites, isLockingNodeWrites } from './node-lock'
export * from './mutation-impact'
export * from './variables/bindings'
export * from './variables/unsupported'
export type { VariableModeFallback } from './variables'
export { modesDefaultFirst } from './variables'
export * from './variables/token'
export * from './variables/fingerprint'
export * from './plugin-data/field'
export * from './plugin-data/fields'
export {
  canRescaleNode,
  collectScaleTree,
  rescaleNodeTree,
  rescaleNodeTreeFrom,
  scaleNodeChanges
} from './scaling'
import { omitBy, pick } from 'es-toolkit/object'
import { isUndefined } from 'es-toolkit/predicate'

import { TRANSFORM_FIELDS, SIZE_FIELDS } from './fields/geometry'
export { TRANSFORM_FIELDS, SIZE_FIELDS } from './fields/geometry'
import { AUTO_LAYOUT_FIELDS, SIZE_CONSTRAINT_FIELDS } from './fields/layout'
export { AUTO_LAYOUT_FIELDS, SIZE_CONSTRAINT_FIELDS } from './fields/layout'
export { childIdsTopFirst, stacksFirstOnTop } from './stacking'
export { CORNER_FIELDS, PAINT_FIELDS, STROKE_FIELDS } from './fields/appearance'
export {
  TEXT_METRIC_FIELDS,
  TEXT_SHAPING_FIELDS,
  TEXT_LAYOUT_FIELDS,
  TEXT_DECORATION_FIELDS,
  TEXT_STYLE_FIELDS,
  SHARED_TEXT_STYLE_FIELDS
} from './fields/text'
export * from './transfer'
export * from './instance-overrides'
export * from './asset-keys'
export * from './images'
export * from './components/properties'
export * from './components/variants'
export * from './slots/frames'
export { componentDefinition, instanceMainComponent } from './instances/main-component'
export { instanceDetachment, linkToMainComponents } from './instances/standalone'
export { canCreateInstance, createsComponentCycle, cycleSafeParent } from './instances/cycles'
export {
  exposableInstances,
  exposedInstances,
  instanceExposureIssue,
  type InstanceExposureIssue
} from './components/exposure'
export * from './slots/content'
export * from './slots/authoring'
export { renewCopiedProperties } from './components/copied-properties'
export * from './slots/limits'
export * from './behaviours/kinds'
export * from './icons/schema'
export * from './icons/model'
export * from './icons/glyph'
export * from './behaviours/layers'
export * from './behaviours/model'
export * from './behaviours/spec'
export * from './copy'
export * from './image-filters'
export {
  createDefaultNode,
  defaultStrokeAlign,
  FITTED_CONTAINER_TYPES,
  newStrokeGeometry
} from './node-defaults'
export {
  copyInstanceComponentProps,
  findInstanceAncestor,
  hasInstanceOverride,
  INSTANCE_FOLLOWED_FIELDS,
  INSTANCE_OVERRIDE_FIELDS,
  INSTANCE_SYNC_FIELDS,
  INSTANCE_SYNC_PROPS,
  INSTANCE_SYNC_TEXT_PROPS,
  recordInstanceOverride,
  recordNestedSwap
} from './instances'
export {
  clearInstanceOverrides,
  cloneInstanceOverrideState,
  forEachInstanceOverride,
  getInstanceOverride,
  setInstanceOverride,
  type InstanceOverrideState
} from './instance-overrides'
export * from './snap'
export * from './export-format'
export * from './export-scale'
export * from './coordinate'
export * from './layout-sizing'
export * from './pattern'
export * from './group-bounds'
export * from './constants'
export * from './geometry'
export * from './guides'
export * from './layout-guides'
export * from './font-style'
export * from './paragraphs'
export * from './shared-styles'
export { default as TransformMatrix } from './matrix'
export type { Mat3 } from './matrix'
export { DEFAULT_HISTORY_LIMIT, UndoManager, type UndoEntry, type UndoManagerOptions } from './undo'

import { removeStaleBindings } from './bindings'
export { CommittedGraphEventError } from './buffered-events'
import { BufferedSceneEmitter } from './buffered-events'
import { DEFAULT_INTER_VERSION } from './constants'
import { cloneNodeProps } from './copy'
import { styleAfterFieldChanges } from './css-model/sync'
import { bindNodeEvents, createdOneByOne } from './events'
import type { ProjectFont } from './fonts'
import * as HitTest from './hit-test'
import { LayerIndex } from './spatial'
export type { DropTargetOptions } from './hit-test'
import { renewCopiedProperties } from './components/copied-properties'
import * as Instances from './instances'
import { followMainComponents } from './instances/standalone'
import Matrix, { type Mat3 } from './matrix'
import { CONTAINER_TYPES, createDefaultNode } from './node-defaults'
import { editableCopy, isLockingNodeWrites, lockNode, relockNode, writingNodes } from './node-lock'
import type { PackedLayers } from './packed/batch'
import {
  holdsText,
  type NodeFields,
  type ReadableField,
  type SearchField,
  setsField
} from './packed/layer'
import { PackedNodeMap } from './packed/map'
import { fontRelativeChanges } from './paragraphs'
import { updateNodePreview, type NodePreviewObserver } from './preview'
import { randomIndex } from './random'
import { styleDetachmentChanges } from './shared-styles'
import { releaseCopiedSlots } from './slots/authoring'
import { markSourceFieldsEdited } from './source-metadata'
import { GLYPH_AFFECTING_KEYS, invalidateTextCaches, TEXT_PICTURE_KEYS } from './text-picture'
import { remapCopiedReferences } from './transfer/copied'
import * as Variables from './variables'
import { VariableMethods } from './variables/methods'
import { normalizeVectorNetwork } from './vector-network'
import { WorkInProgress } from './work-in-progress'

export type { GUID, Color, Size, Vector } from './primitives'
export * from './types'
export * from './hyperlinks'
export { sortedWidthProfile } from './stroke-width'

import {
  getAbsolutePosition,
  getNodeLocalMatrix,
  getParentWorldMatrix,
  isTranslationOnly,
  localTransformFromWorld
} from './coordinate'
import type { Rect, Vector } from './primitives'
import type {
  DocumentColorSpace,
  EnabledLibraryBinding,
  InterVersion,
  NodeType,
  NodeChangeObserver,
  SceneGraphEventHandlers,
  SceneNode,
  Variable,
  VariableCollection,
  VariableType,
  VariableValue
} from './types'

export {
  cloneVectorNetwork,
  mergeVectorNetworks,
  normalizeVectorNetwork,
  transformVectorNetwork,
  validateVectorNetwork,
  vectorNetworksEqual
} from './vector-network'

/** Figma reads both parts of a GUID as signed 32-bit integers and drops records beyond them. */
const MAX_ID_SESSION = 0x7fffffff

/** Sessions 0 and 1 hold FIG's document and internal-resource records and counter GUIDs. */
const FIRST_RANDOM_SESSION = 2

/** A random session, as Yjs picks each document's `clientID`, so processes never share IDs. */
function randomIdSession(): number {
  return FIRST_RANDOM_SESSION + randomIndex(MAX_ID_SESSION - FIRST_RANDOM_SESSION + 1)
}

let idSession = randomIdSession()
let nextLocalID = 1

/**
 * Sets the session part of the IDs this process mints, as in Figma's `sessionID:localID` GUIDs.
 * Every process starts in a random session, so layers that the editor, the CLI, or MCP add to
 * copies of one file never share IDs. Tests and fixtures that need the same IDs on every run
 * set a fixed session or give the graph its own generator. Returns the previous session.
 */
export function setIdSession(sessionId: number): number {
  if (!Number.isInteger(sessionId) || sessionId < 0 || sessionId > MAX_ID_SESSION) {
    throw new RangeError('sessionId must be a non-negative 31-bit integer')
  }
  const previous = idSession
  idSession = sessionId
  return previous
}

export function generateId(): string {
  return `${idSession}:${nextLocalID++}`
}

/** A new list without `id`, since undo steps and views can hold the old one. */
function without(ids: readonly string[], id: string): string[] {
  return ids.filter((other) => other !== id)
}

export { captureGraphCheckpoint } from './checkpoint'

/** CSS written as is gives way to the fields set after it, in the same change. */
function withStyleGivingWay(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
  if ('style' in changes) return changes
  const style = styleAfterFieldChanges(node, Object.keys(changes))
  return style ? { ...changes, style } : changes
}

export class SceneGraph extends VariableMethods {
  nodes = new Map<string, SceneNode>()
  images = new Map<string, Uint8Array>()
  /** Fonts the document carries itself, by family; see `fonts.ts`. */
  fonts = new Map<string, ProjectFont>()
  variables = new Map<string, Variable>()
  variableCollections = new Map<string, VariableCollection>()
  activeMode = new Map<string, string>()
  rootId: string
  figKiwiVersion: number | null = null
  /** Deflated kiwi schema bytes from the original .fig file, preserved for roundtrip fidelity. */
  figSchemaDeflated: Uint8Array | null = null
  documentColorSpace: DocumentColorSpace = 'srgb'
  /** The layer the file's thumbnail shows, Figma's Set as thumbnail; null for the default. */
  thumbnailNodeId: string | null = null
  interVersion: InterVersion = DEFAULT_INTER_VERSION
  enabledLibraries = new Map<string, EnabledLibraryBinding>()
  readonly emitter = new BufferedSceneEmitter()
  private absPosCache = new Map<string, Vector>()
  /**
   * Where layers sit on the canvas, for hit testing a large document. Not
   * enumerable: it points back at the graph, and code that walks or
   * serializes the graph's own fields must not loop through it.
   */
  declare readonly layerIndex: LayerIndex
  private readonly work = new WorkInProgress()
  private previewObservers: readonly NodePreviewObserver[] = []
  private readonly changeObservers = new Set<NodeChangeObserver>()
  private importedIdGenerator: (() => string) | undefined
  positionPreviewVersion = 0
  instanceIndex = new Map<string, Set<string>>()

  /**
   * The layers a breakpoint copy follows, with some none follows any more; undefined until asked
   * for, and after layers came or were replaced without the graph hearing of each.
   */
  private responsiveSources: Set<string> | undefined

  constructor(private readonly idGenerator: () => string = generateId) {
    super()
    Object.defineProperty(this, 'layerIndex', { value: new LayerIndex(this) })
    const root = createDefaultNode(this.idGenerator, 'FRAME', {
      name: 'Document',
      width: 0,
      height: 0
    })
    this.rootId = root.id
    lockNode(root, 0)
    this.nodes.set(root.id, root)

    this.addPage('Page 1')
  }
  /** Keeps `font` with the document, replacing a family of the same name. */
  setProjectFont(font: ProjectFont): void {
    this.fonts.set(font.family, font)
    this.emitter.emit('fonts:changed', font.family)
  }

  /** Stops keeping a family with the document; its text then draws with what the host has. */
  removeProjectFont(family: string): boolean {
    if (!this.fonts.delete(family)) return false
    this.emitter.emit('fonts:changed', family)
    return true
  }

  addPage(name: string): Readonly<SceneNode> {
    return this.createNode('CANVAS', this.rootId, { name, width: 0, height: 0 })
  }

  getPages(includeInternal = false): Readonly<SceneNode>[] {
    return this.getChildren(this.rootId).filter(
      (n) => n.type === 'CANVAS' && (includeInternal || !n.internalOnly)
    )
  }
  getAllNodes(): Iterable<Readonly<SceneNode>> {
    return this.nodes.values()
  }
  getNode(id: string): Readonly<SceneNode> | undefined {
    return this.nodes.get(id)
  }
  /** Whether the graph holds a node with this id. */
  hasNode(id: string): boolean {
    return this.nodes.has(id)
  }
  /** How many nodes the graph holds, the document root and its pages included. */
  get nodeCount(): number {
    return this.nodes.size
  }
  /** Calls `fn` for each node in insertion order; returning `false` stops the walk. */
  forEachNode(fn: (node: Readonly<SceneNode>, id: string) => unknown): void {
    for (const [id, node] of this.nodes) if (fn(node, id) === false) return
  }
  /** The nodes of one of `types`, in insertion order. Cheaper than filtering every node. */
  nodesOfType(...types: NodeType[]): Array<Readonly<SceneNode>> {
    if (this.nodes instanceof PackedNodeMap) return this.nodes.ofType(types)
    return [...this.nodes.values()].filter((node) => types.includes(node.type))
  }
  /** The ids among `ids`, in that order, of nodes of one of `types`; makes no object of any. */
  idsOfType(ids: readonly string[], ...types: NodeType[]): string[] {
    if (this.nodes instanceof PackedNodeMap) return this.nodes.idsOfType(types, ids)
    return ids.filter((id) => {
      const node = this.nodes.get(id)
      return !!node && types.includes(node.type)
    })
  }
  /**
   * The nodes, in insertion order, where at least one of `fields` differs from what a new node
   * of the type has, such as `nodesSetting('shader')`. Cheaper than filtering every node.
   */
  nodesSetting(...fields: SearchField[]): Array<Readonly<SceneNode>> {
    if (this.nodes instanceof PackedNodeMap) return this.nodes.setting(fields)
    return [...this.nodes.values()].filter((node) => setsField(node, fields))
  }
  /** The nodes whose name starts with `prefix`, in insertion order. */
  nodesNamed(prefix: string): Array<Readonly<SceneNode>> {
    if (this.nodes instanceof PackedNodeMap) return this.nodes.named(prefix)
    return [...this.nodes.values()].filter((node) => node.name.startsWith(prefix))
  }
  /**
   * The ids of the nodes with the text `text` somewhere in `field`, at any depth, in insertion
   * order, such as those with some plugin data. A few more may be among them, so check each.
   */
  nodeIdsHolding(field: SearchField, text: string): string[] {
    if (this.nodes instanceof PackedNodeMap) return this.nodes.holding(field, text)
    return Array.from(this.nodes).flatMap(([id, node]) => (holdsText(node[field], text) ? id : []))
  }
  /**
   * `fields` of the nodes with `ids`, in that order, ids the graph lacks left out. For a few
   * fields of many nodes: on a graph that packs its nodes it makes no object of any of them.
   */
  readNodeFields<Field extends ReadableField>(
    ids: Iterable<string>,
    fields: readonly Field[]
  ): NodeFields<Field>[] {
    if (this.nodes instanceof PackedNodeMap) return this.nodes.readFields(ids, fields)
    return Array.from(ids).flatMap((id) => this.nodes.get(id) ?? [])
  }
  /** Node ids in insertion order, without copying them into an array. */
  nodeIds(): IterableIterator<string> {
    return this.nodes.keys()
  }
  /** `[id, node]` pairs in insertion order, without copying them into an array. */
  nodeEntries(): IterableIterator<[string, Readonly<SceneNode>]> {
    return this.nodes.entries()
  }
  /** A new map with the same node objects, for code that compares or restores the graph later. */
  copyNodeMap(): Map<string, SceneNode> {
    return new Map(this.nodes)
  }
  /**
   * Stores `node` under its id as is: no event, no style sync, no instance index. Only for
   * restoring snapshots, loading files and building fixtures; edits go through `createNode`.
   */
  setNodeRaw(node: SceneNode): void {
    lockNode(node, this.nodes.size)
    this.noteResponsiveSource(node)
    this.nodes.set(node.id, node)
    this.layerIndex.reset()
  }
  /**
   * Writes fields onto a node as they are: no event, no style sync, no undo record; the raw
   * counterpart of `updateNode`. For code that builds layers outside an edit, such as importers
   * and graph copies, or that sends its own events; every other write goes through `updateNode`.
   * Fields named in `absent` are removed from the node.
   */
  setNodeFieldsRaw(
    id: string,
    changes: Partial<SceneNode>,
    absent: readonly (keyof SceneNode)[] = []
  ): void {
    const node = this.nodes.get(id)
    if (!node) return
    this.keepNodeObject(id)
    this.noteResponsiveSource(changes)
    writingNodes(() => {
      Object.assign(node, changes)
      for (const key of absent) Reflect.deleteProperty(node, key)
    })
    relockNode(node)
  }
  /**
   * Edits a node through a shallow copy, then writes the fields `edit` replaced as
   * `setNodeFieldsRaw` does. For builders that set many fields in steps; replace a nested array
   * or object rather than change it in place, since the copy shares them with the node.
   */
  editNodeRaw(id: string, edit: (draft: SceneNode) => void): void {
    const node = this.nodes.get(id)
    if (!node) return
    const draft = { ...node }
    edit(draft)
    const changes: Partial<SceneNode> = {}
    for (const key of Object.keys(draft) as (keyof SceneNode)[]) {
      if (draft[key] !== node[key]) Object.assign(changes, { [key]: draft[key] })
    }
    this.setNodeFieldsRaw(id, changes)
  }
  /** Drops a node without events or touching its parent; the raw counterpart of `deleteNode`. */
  deleteNodeRaw(id: string): boolean {
    this.layerIndex.reset()
    return this.nodes.delete(id)
  }
  /** Replaces every node at once, as a snapshot restore or a library revision load does. */
  replaceNodes(nodes: Map<string, SceneNode>): void {
    if (isLockingNodeWrites()) for (const node of nodes.values()) lockNode(node, nodes.size)
    this.nodes = (this.packsIdleNodes && PackedNodeMap.create(nodes)) || nodes
    this.absPosCache.clear()
    this.layerIndex.reset()
    this.responsiveSources = undefined
  }
  /**
   * From now on keeps the layers no one edits in the engine's memory, about a third of what
   * their objects take, as the host calls `packIdleNodes`. Does nothing where the engine cannot
   * run. A layer read again may be another object, equal to the one before, once nothing held it.
   */
  enableNodePacking(): void {
    if (this.packsIdleNodes) return
    this.nodes = PackedNodeMap.create(this.nodes) ?? this.nodes
  }
  /** Whether `enableNodePacking` took effect. */
  get packsIdleNodes(): boolean {
    return this.nodes instanceof PackedNodeMap
  }
  /**
   * Packs up to `limit` layers no one edited for a round, some 50 µs each; for a host to call
   * when it is idle. Returns whether the round has more to pack; the next call starts another.
   */
  packIdleNodes(limit: number): boolean {
    if (!(this.nodes instanceof PackedNodeMap)) return false
    return this.nodes.settle(limit)
  }
  /**
   * Adds the layers `packLayers` packed on another thread, straight into the engine's memory of
   * a graph that packs its nodes: `nodes:loaded` tells of them, not `node:created`. The layers
   * they go in, and `instanceIndex`, are the caller's to update. Throws, and adds none, when the
   * graph does not pack or has one of them already.
   */
  loadPackedNodes(layers: PackedLayers): void {
    if (!(this.nodes instanceof PackedNodeMap)) throw new Error('The graph does not pack its nodes')
    this.nodes.load(layers)
    this.layerIndex.reset()
    this.responsiveSources = undefined
    const { ids, parentIds } = layers
    for (const observer of this.changeObservers) {
      if (observer.loaded) observer.loaded(ids)
      else createdOneByOne(this, (node) => observer.created(node))(ids)
    }
    this.emitter.emit('nodes:loaded', ids, parentIds)
  }

  /** Tells a packing graph a node is about to be written, for writes no observer hears of. */
  private keepNodeObject(id: string): void {
    if (this.nodes instanceof PackedNodeMap) this.nodes.wake(id)
  }
  onNodeEvents(handlers: SceneGraphEventHandlers): () => void {
    return bindNodeEvents(this, this.emitter, handlers)
  }

  /**
   * Tells `observer` about each node an edit adds and, before it changes, each node it is about
   * to change, so a recorder can keep the node as it was. Unlike node events these are never
   * buffered. Graph methods report the nodes they change; code that writes into a node directly
   * reports it with `willChangeNode` first.
   */
  observeNodeChanges(observer: NodeChangeObserver): () => void {
    this.changeObservers.add(observer)
    return () => this.changeObservers.delete(observer)
  }

  /** Tells `observeNodeChanges` observers that `node` is about to change. */
  willChangeNode(node: SceneNode | undefined): void {
    if (!node) return
    this.keepNodeObject(node.id)
    for (const observer of this.changeObservers) observer.before(node)
  }

  countDescendants(nodeId: string): number {
    // Layers still to look into. A list, since a page can be deeper than calls can nest.
    const parents = [this.nodes.get(nodeId)]
    let count = 0
    for (let parent = parents.pop(); parent; parent = parents.pop()) {
      count += parent.childIds.length
      for (const id of parent.childIds) {
        const child = this.nodes.get(id)
        if (child && child.childIds.length > 0) parents.push(child)
      }
    }
    return count
  }

  createVariable(
    ...[name, type, collectionId, value]: [
      name: string,
      type: VariableType,
      collectionId: string,
      value?: VariableValue
    ]
  ): Variable {
    const newId = () => this.generateEntityId()
    return Variables.createVariable(this, newId, name, type, collectionId, value)
  }

  createCollection(name: string): VariableCollection {
    // The collection and its first mode get their ids before the graph holds either.
    const given = new Set<string>()
    return Variables.createCollection(this, () => this.generateEntityId(given), name)
  }

  createMode(collectionId: string, name: string, copiedModeId?: string): string | undefined {
    const newId = () => this.generateEntityId()
    return Variables.createMode(this, newId, collectionId, name, copiedModeId)
  }

  /** The layers right inside one, in order; an id without a layer is left out. */
  getChildren(id: string): Readonly<SceneNode>[] {
    const childIds = this.nodes.get(id)?.childIds ?? []
    return childIds.flatMap((childId) => this.nodes.get(childId) ?? [])
  }

  isContainer(id: string): boolean {
    const type = this.nodes.get(id)?.type
    return type !== undefined && CONTAINER_TYPES.has(type)
  }

  isDescendant(childId: string, ancestorId: string): boolean {
    return this.closest(childId, ({ id }) => id === ancestorId) !== undefined
  }

  /**
   * The node itself or its nearest ancestor that matches. The walk visits at most as many nodes
   * as the graph holds, so a parent cycle in bad data cannot hang it.
   */
  closest(id: string, match: (node: SceneNode) => boolean): SceneNode | undefined {
    let current = this.nodes.get(id)
    for (let steps = 0; current && steps < this.nodes.size; steps++) {
      if (match(current)) return current
      current = current.parentId ? this.nodes.get(current.parentId) : undefined
    }
    return undefined
  }

  clearAbsPosCache(): void {
    this.absPosCache.clear()
  }

  /** Where a layer's own corner is on the page. Kept until a layer moves. */
  getAbsolutePosition(id: string): Vector {
    const known = this.absPosCache.get(id)
    if (known) return known
    const node = this.getNode(id)
    if (!node) return { x: 0, y: 0 }
    const position = getAbsolutePosition(node, this)
    this.absPosCache.set(id, position)
    return position
  }

  getAbsoluteBounds(id: string): Rect {
    const { width = 0, height = 0 } = this.nodes.get(id) ?? {}
    const { x, y } = this.getAbsolutePosition(id)
    return { x, y, width, height }
  }
  /**
   * An ID that nothing in the document has, nor `issued`, which holds those given out for things
   * the document gets later and takes this one too. Each ID in use can come up once, as for a
   * sequence that walks past a large import; a generator that gives more of them repeats itself.
   */
  private generateEntityId(issued?: Set<string>): string {
    const mint = this.importedIdGenerator ?? this.idGenerator
    const isFree = (id: string) => !this.isEntityIdTaken(id) && !issued?.has(id)
    let id = mint()
    if (!isFree(id)) {
      let triesLeft = this.entityIdCount() + (issued?.size ?? 0)
      do {
        if (triesLeft-- === 0) throw new Error('The ID generator only returned IDs that are in use')
        id = mint()
      } while (!isFree(id))
    }
    issued?.add(id)
    return id
  }
  private entityIdCount(): number {
    let count = this.nodes.size + this.variables.size + this.variableCollections.size
    for (const collection of this.variableCollections.values()) count += collection.modes.length
    return count
  }
  /** Whether a node, variable, collection, or mode has this id. */
  isEntityIdTaken(id: string): boolean {
    if (this.nodes.has(id) || this.variables.has(id) || this.variableCollections.has(id))
      return true
    // Callers replace collection maps and edit `modes` in place (history snapshots, transfer,
    // undo), so an index of mode IDs would go stale; walk them without allocating instead.
    for (const collection of this.variableCollections.values()) {
      for (const mode of collection.modes) if (mode.modeId === id) return true
    }
    return false
  }
  /** Rebuilds `instanceIndex` from the layers, after they were replaced without the graph hearing. */
  indexInstances(): void {
    this.instanceIndex.clear()
    for (const node of this.nodesOfType('INSTANCE')) this.indexInstance(node)
  }
  private indexInstance(node: Readonly<Pick<SceneNode, 'id' | 'type' | 'componentId'>>): void {
    if (node.type !== 'INSTANCE' || !node.componentId) return
    const instances = this.instanceIndex.get(node.componentId)
    if (instances) instances.add(node.id)
    else this.instanceIndex.set(node.componentId, new Set([node.id]))
  }
  /** Moves a layer in `instanceIndex` for a change to its component, or to or from an instance. */
  private reindexInstance(node: SceneNode, changes: Partial<SceneNode>): void {
    if (node.type === 'INSTANCE' && node.componentId)
      this.instanceIndex.get(node.componentId)?.delete(node.id)
    this.indexInstance({
      id: node.id,
      type: changes.type ?? node.type,
      componentId: 'componentId' in changes ? (changes.componentId ?? null) : node.componentId
    })
  }
  /**
   * Whether a breakpoint copy may follow this layer. Asked at every edit, and nearly always no,
   * so it is answered without looking at the layer's page.
   */
  mayHaveResponsiveCopies(id: string): boolean {
    this.responsiveSources ??= new Set(
      this.nodesSetting('responsiveSource').flatMap((node) => node.responsiveSource ?? [])
    )
    return this.responsiveSources.has(id)
  }
  private noteResponsiveSource({ responsiveSource }: Partial<SceneNode>): void {
    if (responsiveSource) this.responsiveSources?.add(responsiveSource)
  }
  private registerNode(node: SceneNode, parentId: string | null): SceneNode {
    node.parentId = parentId
    this.noteResponsiveSource(node)
    lockNode(node, this.nodes.size)
    this.nodes.set(node.id, node)
    this.layerIndex.moved(node.id)
    for (const observer of this.changeObservers) observer.created(node)
    this.indexInstance(node)
    this.emitter.emit('node:created', node)
    return node
  }
  /** Publish synchronous graph events only after the supplied mutation succeeds. */
  withBufferedEvents<T>(action: () => T): T {
    return this.emitter.batch(action)
  }

  createNode(
    type: NodeType,
    parentId: string,
    overrides: Partial<SceneNode> = {}
  ): Readonly<SceneNode> {
    const node = createDefaultNode(() => this.generateEntityId(), type, overrides)
    return this.addLastIn(parentId, node)
  }

  /** Makes a layer under a known id, which its parent may list already, as a file's does. */
  createNodeWithId(
    id: string,
    type: NodeType,
    parentId: string | null,
    overrides: Partial<SceneNode> = {}
  ): Readonly<SceneNode> {
    const node = createDefaultNode(() => id, type, overrides)
    node.id = id
    return this.addListed(parentId, node)
  }

  /**
   * Adds a node built whole, such as one `createDefaultNode` made and a reader filled in, as the
   * last child of `parentId`, without copying it as `createNodeWithId` does. An empty id gets a
   * new one, as `createNode` gives; the node's `parentId` is set here.
   */
  adoptNode(node: SceneNode, parentId: string): Readonly<SceneNode> {
    if (!node.id) node.id = this.generateEntityId()
    return this.addListed(parentId, node)
  }

  /** Adds a layer to a parent that may list it already, and then keeps its place. */
  private addListed(parentId: string | null, node: SceneNode): SceneNode {
    const listed = parentId !== null && this.nodes.get(parentId)?.childIds.includes(node.id)
    return listed ? this.registerNode(node, parentId) : this.addLastIn(parentId, node)
  }

  private addLastIn(parentId: string | null, node: SceneNode): SceneNode {
    const parent = parentId === null ? undefined : this.nodes.get(parentId)
    if (parent) {
      this.willChangeNode(parent)
      this.appendChildId(parent, node.id)
    }
    return this.registerNode(node, parentId)
  }

  static TEXT_PICTURE_KEYS: ReadonlySet<string> = TEXT_PICTURE_KEYS
  static GLYPH_AFFECTING_KEYS: ReadonlySet<string> = GLYPH_AFFECTING_KEYS

  /** Fields that move a layer, or the layers inside it, on the canvas. */
  private static readonly PLACEMENT_KEYS: ReadonlySet<string> = new Set([
    ...TRANSFORM_FIELDS,
    ...SIZE_FIELDS,
    'parentId',
    'childIds',
    'type'
  ])

  /**
   * Tells the layer index what an edit of `keys` moves. A new size of a layer that is neither
   * rotated nor flipped moves its own box only: its layers stay where they are, as they turn
   * and flip around its center only when it does.
   */
  private placementChanged(node: SceneNode, keys: readonly string[]): void {
    const placement = keys.filter((key) => SceneGraph.PLACEMENT_KEYS.has(key))
    if (placement.length === 0) return
    const sizeOnly = placement.every((key) => key === 'width' || key === 'height')
    if (sizeOnly && !node.rotation && !node.flipX && !node.flipY) this.layerIndex.resized(node.id)
    else this.layerIndex.moved(node.id)
  }
  static LAYOUT_AFFECTING_KEYS: ReadonlySet<string> = new Set([
    ...TRANSFORM_FIELDS,
    ...SIZE_FIELDS,
    ...AUTO_LAYOUT_FIELDS,
    'layoutPositioning',
    'layoutGrow',
    'layoutAlignSelf',
    'horizontalConstraint',
    'verticalConstraint',
    'gridPosition',
    'gridChildHorizontalAlign',
    ...SIZE_CONSTRAINT_FIELDS
  ])

  /** Has `updateNode` only preview what it is asked in `fn`; `beforeUpdate` hears of each first. */
  runPreviewUpdates(fn: () => void, beforeUpdate?: NodePreviewObserver): void {
    const outerObservers = this.previewObservers
    if (beforeUpdate) this.previewObservers = [...outerObservers, beforeUpdate]
    try {
      this.work.during('preview', fn)
    } finally {
      this.previewObservers = outerObservers
    }
  }

  /** What `fn` changes keeps what its layers remember of the file they came from. */
  preserveSourceMetadataDuring<T>(fn: () => T): T {
    return this.work.during('keeping-source', fn)
  }

  /**
   * Brings in what a file holds, which is no edit of it. New entities get their ids from
   * `idGenerator`, or from that of the import this one is a part of.
   */
  applyImportedStateDuring<T>(fn: () => T, idGenerator?: () => string): T {
    const outerGenerator = this.importedIdGenerator
    if (idGenerator) this.importedIdGenerator = idGenerator
    try {
      return this.work.during('import', () => this.preserveSourceMetadataDuring(fn))
    } finally {
      this.importedIdGenerator = outerGenerator
    }
  }

  /**
   * Lays out what the document already holds: a page as it loads, or again once its fonts
   * arrive. What this writes derives from the document; an edit's own layout is not this.
   */
  applyDerivedLayoutDuring(fn: () => void): void {
    this.work.during('derived-layout', fn)
  }

  /** Writes what layout measured after an edit. */
  withLayoutMutations(fn: () => void): void {
    this.work.during('layout', fn)
  }

  get isPreservingSourceMetadata(): boolean {
    return this.work.includes('keeping-source')
  }

  get isApplyingImportedState(): boolean {
    return this.work.includes('import')
  }

  get isApplyingDerivedLayout(): boolean {
    return this.work.includes('derived-layout')
  }

  get isApplyingLayout(): boolean {
    return this.work.includes('layout')
  }

  updateNodePositionPreview(id: string, x: number, y: number): void {
    this.updateNodePreview(id, { x, y })
  }
  updateNodePreview(id: string, changes: Partial<SceneNode>): void {
    const node = this.nodes.get(id)
    if (node) {
      this.keepNodeObject(id)
      changes = fontRelativeChanges(node, changes)
      this.noteResponsiveSource(changes)
    }
    let previous: Partial<SceneNode> = {}
    const appliedChanges = updateNodePreview(this, id, changes, (node, applied) => {
      previous = pick(node, Object.keys(applied) as (keyof SceneNode)[])
      for (const observe of this.previewObservers) observe(node, applied)
    })
    if (!appliedChanges) return
    const changed = this.nodes.get(id)
    if (changed) this.placementChanged(changed, Object.keys(appliedChanges))
    this.emitter.emit('node:previewUpdated', id, appliedChanges, previous)
  }

  updateNode(id: string, changes: Partial<SceneNode>): void {
    if (this.work.includes('preview')) {
      this.updateNodePreview(id, changes)
      return
    }

    const node = this.nodes.get(id)
    if (!node) return
    changes = styleDetachmentChanges(node, omitBy(changes, isUndefined))
    this.applyNodeChanges(node, fontRelativeChanges(node, changes))
  }

  /** Replay captured properties without dropping explicit undefined values or absent keys. */
  restoreNodeProperties(
    id: string,
    changes: Partial<SceneNode>,
    absent: readonly (keyof SceneNode)[]
  ): void {
    const node = this.nodes.get(id)
    if (node) this.applyNodeChanges(node, changes, absent)
  }

  /**
   * CSS kept as written gives way to the fields an edit sets after it. What layout measures is
   * its result, not an edit written over the layer's CSS.
   */
  private styleGivingWay(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
    if (this.isApplyingLayout || this.isApplyingDerivedLayout) return changes
    const given = withStyleGivingWay(node, changes)
    if (given !== changes) this.emitter.emit('node:styleGaveWay', node.id, node.style)
    return given
  }

  private applyNodeChanges(
    node: SceneNode,
    changes: Partial<SceneNode>,
    absent: readonly (keyof SceneNode)[] = []
  ): void {
    this.willChangeNode(node)
    const asked = { ...changes }
    // A field taken off the layer counts as changed, and listeners hear of it as undefined.
    for (const field of absent) asked[field] = undefined
    this.forgetWhatFollows(node, asked)

    if (asked.vectorNetwork) asked.vectorNetwork = normalizeVectorNetwork(asked.vectorNetwork)
    const written = this.styleGivingWay(node, asked)
    const previous: Partial<SceneNode> = {}
    for (const field of Object.keys(written)) Reflect.set(previous, field, Reflect.get(node, field))
    writingNodes(() => {
      Object.assign(node, written)
      for (const paints of ['fills', 'strokes'] as const) {
        if (written[paints]) removeStaleBindings(node, paints, written)
      }
      for (const field of absent) Reflect.deleteProperty(node, field)
    })
    relockNode(node)
    this.emitter.emit('node:updated', node.id, written, previous)
  }

  /** Drops or updates all that was worked out from the fields of a layer about to change. */
  private forgetWhatFollows(node: SceneNode, changes: Partial<SceneNode>): void {
    const fields = Object.keys(changes)
    if (fields.some((field) => SceneGraph.LAYOUT_AFFECTING_KEYS.has(field))) this.clearAbsPosCache()
    this.placementChanged(node, fields)
    if ('componentId' in changes || 'type' in changes) this.reindexInstance(node, changes)
    this.noteResponsiveSource(changes)
    const isEdit = !this.isPreservingSourceMetadata && !this.isApplyingLayout
    writingNodes(() => {
      if (node.type === 'TEXT') invalidateTextCaches(node, changes)
      if (isEdit) markSourceFieldsEdited(node, fields)
    })
  }

  private appendChildId(parent: SceneNode, childId: string): void {
    writingNodes(() => {
      const childIds = editableCopy(parent.childIds)
      childIds.push(childId)
      parent.childIds = childIds
    })
  }

  /** Moves a layer to the end of another parent, drawn where it was. */
  reparentNode(nodeId: string, newParentId: string): void {
    const node = nodeId === this.rootId ? undefined : this.nodes.get(nodeId)
    const newParent = this.nodes.get(newParentId)
    if (!node || !newParent || node.parentId === newParentId) return
    if (this.isDescendant(newParentId, nodeId)) return
    const { parentId: oldParentId } = node
    const oldParent = oldParentId ? this.nodes.get(oldParentId) : undefined
    for (const changing of [node, oldParent, newParent]) this.willChangeNode(changing)
    this.clearAbsPosCache()
    this.layerIndex.moved(nodeId)

    // The layer stays where it is drawn, so its place in the new parent makes up for the move.
    const from = this.parentWorldMatrix(oldParent)
    const to = this.parentWorldMatrix(newParent)
    writingNodes(() => {
      if (oldParent) oldParent.childIds = without(oldParent.childIds, nodeId)
      this.appendChildId(newParent, nodeId)
      node.parentId = newParentId
      if (isTranslationOnly(from) && isTranslationOnly(to)) {
        node.x += from[2] - to[2]
        node.y += from[5] - to[5]
        return
      }
      const drawn = Matrix.multiply(from, getNodeLocalMatrix(node))
      Object.assign(node, localTransformFromWorld(node, drawn, to))
    })

    this.emitter.emit('node:reparented', nodeId, oldParentId, newParentId)
  }

  private parentWorldMatrix(parent: SceneNode | undefined): Mat3 {
    return getParentWorldMatrix(parent, this)
  }

  /** Puts a layer at `insertIndex` among the others of a parent, or last when that is past them. */
  reorderChild(nodeId: string, parentId: string, insertIndex: number): void {
    const siblings = this.nodes.get(parentId)?.childIds ?? []
    const last = siblings.includes(nodeId) ? siblings.length - 1 : siblings.length
    this.placeChild(nodeId, parentId, Math.min(insertIndex, last))
  }

  insertChildAt(childId: string, parentId: string, index: number): void {
    this.placeChild(childId, parentId, index)
  }

  /** Takes a layer out of its parent and puts it in one at `index`, with its fields as they are. */
  private placeChild(id: string, parentId: string, index: number): void {
    const node = this.nodes.get(id)
    const parent = this.nodes.get(parentId)
    if (!node || !parent || this.isDescendant(parentId, id)) return
    const { parentId: previousParentId } = node
    const previousParent = previousParentId ? this.nodes.get(previousParentId) : undefined
    for (const changing of [node, previousParent, parent]) this.willChangeNode(changing)

    writingNodes(() => {
      if (previousParent) previousParent.childIds = without(previousParent.childIds, id)
      const siblings = without(parent.childIds, id)
      siblings.splice(index, 0, id)
      parent.childIds = siblings
      node.parentId = parentId
    })
    this.clearAbsPosCache()
    this.layerIndex.moved(id)
    this.emitter.emit('node:reordered', id, parentId, index, previousParentId)
  }

  /** Deletes a layer and all in it, the layers inside before it. */
  deleteNode(id: string): void {
    const node = id === this.rootId ? undefined : this.nodes.get(id)
    if (!node) return
    const { parentId, type, componentId } = node
    const parent = parentId ? this.nodes.get(parentId) : undefined
    for (const changing of [node, parent]) this.willChangeNode(changing)
    if (parent) {
      writingNodes(() => {
        parent.childIds = without(parent.childIds, id)
      })
    }
    // Each layer deleted gives this one a new list, so the one gone through stays whole.
    for (const childId of node.childIds) this.deleteNode(childId)

    if (type === 'INSTANCE' && componentId) this.instanceIndex.get(componentId)?.delete(id)
    this.nodes.delete(id)
    this.layerIndex.moved(id)
    this.emitter.emit('node:deleted', id, parentId)
  }

  hitTest(px: number, py: number, scopeId?: string): SceneNode | null {
    return HitTest.hitTest(this, px, py, scopeId)
  }

  /** `pad`, in canvas units, grows each shape's box, as Figma takes clicks just outside one. */
  hitTestDeep(
    px: number,
    py: number,
    scopeId?: string,
    pad = 0,
    options: HitTest.DeepHitOptions = {}
  ): SceneNode | null {
    return HitTest.hitTestDeep(this, px, py, scopeId, pad, options)
  }

  hitTestSelectable(
    px: number,
    py: number,
    scopeId: string,
    selectedIds: ReadonlySet<string>,
    pad = 0
  ): SceneNode | null {
    return HitTest.hitTestSelectable(this, px, py, scopeId, selectedIds, pad)
  }

  hitTestOpenContainer(px: number, py: number, scopeId: string): SceneNode | null {
    return HitTest.hitTestOpenContainer(this, px, py, scopeId)
  }

  isOpenContainer(nodeId: string): boolean {
    return HitTest.isOpenContainer(this, nodeId)
  }

  isPointInNode(nodeId: string, px: number, py: number): boolean {
    return HitTest.isPointInNode(this, nodeId, px, py)
  }

  hitTestDropTarget(
    px: number,
    py: number,
    excludeIds: ReadonlySet<string>,
    scopeId?: string,
    options?: HitTest.DropTargetOptions
  ): SceneNode | null {
    return HitTest.hitTestDropTarget(this, px, py, excludeIds, scopeId, options)
  }

  cloneTree(
    sourceId: string,
    parentId: string,
    overrides: Partial<SceneNode> = {}
  ): SceneNode | null {
    const ids = new Map<string, string>()
    const clone = this.cloneSubtree(sourceId, parentId, overrides, ids)
    // Copies point at one another, as a paste's do: an instance at a component cloned with it,
    // as Figma's clone does, and its override records at its copies' new ids.
    remapCopiedReferences(this, ids)
    // An instance cloned as a component takes over the slots it shows.
    if (clone && clone.type === this.getNode(sourceId)?.type) {
      renewCopiedProperties(this, [clone.id])
      releaseCopiedSlots(this, clone.id)
    }
    if (clone) followMainComponents(this, clone)
    return clone
  }

  /** Copies a layer and all in it, and notes the id each copy got in `ids`. */
  private cloneSubtree(
    originalId: string,
    parentId: string,
    overrides: Partial<SceneNode>,
    ids: Map<string, string>
  ): SceneNode | null {
    const original = this.nodes.get(originalId)
    if (!original) return null
    const fields = cloneNodeProps(original, null)
    // The copy is a layer of its own: the file it comes from has no record of it.
    const source = { ...(fields.source ?? original.source), id: null, orderKey: null }
    const copy = this.createNode(original.type, parentId, { ...fields, source, ...overrides })
    ids.set(originalId, copy.id)
    for (const childId of original.childIds) this.cloneSubtree(childId, copy.id, {}, ids)
    return copy
  }

  createInstance(
    componentId: string,
    parentId: string,
    overrides: Partial<SceneNode> = {}
  ): SceneNode | null {
    return Instances.createInstance(this, componentId, parentId, overrides)
  }

  populateInstanceChildren(
    instanceId: string,
    componentId: string,
    mode: Instances.NodeCloneMode = 'deep'
  ): void {
    Instances.populateInstanceChildren(this, instanceId, componentId, mode)
  }

  swapInstanceComponent(
    instanceId: string,
    componentId: string,
    options?: Instances.SwapInstanceOptions
  ): void {
    Instances.swapInstanceComponent(this, instanceId, componentId, options)
  }

  syncInstances(componentId: string): void {
    Instances.syncInstances(this, componentId)
  }

  syncInstancesTogether(componentIds: Iterable<string>): void {
    Instances.syncInstancesTogether(this, componentIds)
  }

  syncInstance(instanceId: string): void {
    Instances.syncInstance(this, instanceId)
  }

  detachInstance(instanceId: string): void {
    Instances.detachInstance(this, instanceId)
  }

  getMainComponent(instanceId: string): SceneNode | undefined {
    return Instances.getMainComponent(this, instanceId)
  }

  getInstances(componentId: string): SceneNode[] {
    return Instances.getInstances(this, componentId)
  }

  /**
   * The descendants of a layer in depth-first order with their depths. Each layer with children is
   * walked once, so a cycle or repeated links in bad data cannot hang it or repeat its subtree.
   */
  flattenTree(parentId?: string, depth = 0): Array<{ node: SceneNode; depth: number }> {
    const id = parentId ?? this.rootId
    const parent = this.nodes.get(id)
    if (!parent) return []
    const result: Array<{ node: SceneNode; depth: number }> = []
    const pending = [{ node: parent, depth, index: 0 }]
    const walked = new Set([parent])
    while (pending.length > 0) {
      const frame = pending.at(-1)
      if (!frame) break
      if (frame.index >= frame.node.childIds.length) {
        pending.pop()
        continue
      }
      const child = this.nodes.get(frame.node.childIds[frame.index++])
      if (!child) continue
      const container = child.childIds.length > 0
      if (container && walked.has(child)) continue
      result.push({ node: child, depth: frame.depth })
      if (container) {
        walked.add(child)
        pending.push({ node: child, depth: frame.depth + 1, index: 0 })
      }
    }
    return result
  }
}
export * from './annotations'
export * from './class-styles'
export * from './comments'
export { type PackedLayers, packLayers, packUsualFields } from './packed/batch'
export type { NodeFields } from './packed/layer'
export * from './review'
export * from './dev-resources'
export * from './frame-reviews'
export * from './tweaks'
export * from './project-memory'
export * from './prototype'
export * from './screen-links'
export * from './breakpoint-fit'
export * from './prototype-variables'
export * from './prototype-expression-text'
export * from './fonts'
export * from './html-element'
export * from './written'
export { pageMoves } from './written-motion'
export * from './written-states'
export * from './responsive'
export * from './shader'
