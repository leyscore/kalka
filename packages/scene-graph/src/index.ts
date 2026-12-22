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
import { pick } from 'es-toolkit'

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
import type { VariableModeFallback } from './variables'
import { normalizeVectorNetwork } from './vector-network'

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
import type { Color, Rect, Vector } from './primitives'
import type {
  DocumentColorSpace,
  EnabledLibraryBinding,
  InterVersion,
  NodeType,
  NodeChangeObserver,
  SceneGraphEventHandlers,
  SceneNode,
  SourceMetadata,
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

function stripUndefinedProps<T extends object>(obj: T): T {
  const result = {} as T
  for (const key of Object.keys(obj) as (keyof T)[]) {
    const val = obj[key]
    if (val !== undefined) {
      result[key] = val
    }
  }
  return result
}

export { captureGraphCheckpoint } from './checkpoint'

/** CSS written as is gives way to the fields set after it, in the same change. */
function withStyleGivingWay(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
  if ('style' in changes) return changes
  const style = styleAfterFieldChanges(node, Object.keys(changes))
  return style ? { ...changes, style } : changes
}

export class SceneGraph {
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
  private previewMutationDepth = 0
  private previewObservers: NodePreviewObserver[] = []
  private readonly changeObservers = new Set<NodeChangeObserver>()
  private sourceMetadataPreservationDepth = 0
  private importedStateApplicationDepth = 0
  private importedIdGenerator: (() => string) | undefined
  private layoutMutationDepth = 0
  private derivedLayoutDepth = 0
  positionPreviewVersion = 0
  instanceIndex = new Map<string, Set<string>>()

  /**
   * The layers a breakpoint copy follows, with some none follows any more; undefined until asked
   * for, and after layers came or were replaced without the graph hearing of each.
   */
  private responsiveSources: Set<string> | undefined

  constructor(private readonly idGenerator: () => string = generateId) {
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
    const node = this.nodes.get(nodeId)
    if (!node) return 0
    let count = 0
    const stack = [...node.childIds]
    while (stack.length > 0) {
      const id = stack.pop()
      if (id === undefined) break
      count++
      const child = this.nodes.get(id)
      if (child) {
        for (const childId of child.childIds) {
          stack.push(childId)
        }
      }
    }
    return count
  }
  addVariable(variable: Variable): void {
    Variables.addVariable(this, variable)
  }
  removeVariable(id: string): void {
    Variables.removeVariable(this, id)
  }
  addCollection(collection: VariableCollection): void {
    Variables.addCollection(this, collection)
  }
  createVariable(
    name: string,
    type: VariableType,
    collectionId: string,
    value?: VariableValue
  ): Variable {
    return Variables.createVariable(
      this,
      () => this.generateEntityId(),
      name,
      type,
      collectionId,
      value
    )
  }

  createCollection(name: string): VariableCollection {
    // The collection and its default mode are both created before either is registered.
    const issued = new Set<string>()
    return Variables.createCollection(this, () => this.generateEntityId(issued), name)
  }

  createMode(collectionId: string, name: string, sourceModeId?: string): string | undefined {
    return Variables.createMode(
      this,
      () => this.generateEntityId(),
      collectionId,
      name,
      sourceModeId
    )
  }

  removeCollection(id: string): void {
    Variables.removeCollection(this, id)
  }

  getActiveModeId(collectionId: string): string {
    return Variables.getActiveModeId(this, collectionId)
  }

  getNodeVariableModeId(nodeId: string, collectionId: string): string {
    return Variables.getNodeVariableModeId(this, nodeId, collectionId)
  }

  setActiveMode(collectionId: string, modeId: string): void {
    Variables.setActiveMode(this, collectionId, modeId)
  }

  addMode(collectionId: string, modeId: string, name: string, sourceMode?: string): void {
    Variables.addMode(this, collectionId, modeId, name, sourceMode)
  }

  removeMode(collectionId: string, modeId: string): void {
    Variables.removeMode(this, collectionId, modeId)
  }

  renameMode(collectionId: string, modeId: string, name: string): void {
    Variables.renameMode(this, collectionId, modeId, name)
  }

  setDefaultMode(collectionId: string, modeId: string): void {
    Variables.setDefaultMode(this, collectionId, modeId)
  }

  resolveVariable(
    variableId: string,
    modeId?: string,
    visited?: Set<string>
  ): VariableValue | undefined {
    return Variables.resolveVariable(this, variableId, modeId, visited)
  }

  resolveColorVariable(variableId: string): Color | undefined {
    return Variables.resolveColorVariable(this, variableId)
  }

  resolveNumberVariable(variableId: string): number | undefined {
    return Variables.resolveNumberVariable(this, variableId)
  }

  resolveColorVariableForNode(
    nodeId: string,
    variableId: string,
    fallback?: VariableModeFallback
  ): Color | undefined {
    return Variables.resolveColorVariableForNode(this, nodeId, variableId, fallback)
  }

  resolveNumberVariableForNode(
    nodeId: string,
    variableId: string,
    fallback?: VariableModeFallback
  ): number | undefined {
    return Variables.resolveNumberVariableForNode(this, nodeId, variableId, fallback)
  }

  resolveVariableForNode(
    nodeId: string,
    variableId: string,
    fallback?: VariableModeFallback
  ): VariableValue | undefined {
    return Variables.resolveVariableForNode(this, nodeId, variableId, fallback)
  }

  resolveStringVariableForNode(
    nodeId: string,
    variableId: string,
    fallback?: VariableModeFallback
  ): string | undefined {
    return Variables.resolveStringVariableForNode(this, nodeId, variableId, fallback)
  }

  getVariablesForCollection(collectionId: string): Variable[] {
    return Variables.getVariablesForCollection(this, collectionId)
  }

  getVariablesByType(type: VariableType): Variable[] {
    return Variables.getVariablesByType(this, type)
  }

  bindVariable(nodeId: string, field: string, variableId: string): void {
    Variables.bindVariable(this, nodeId, field, variableId)
  }

  unbindVariable(nodeId: string, field: string): void {
    Variables.unbindVariable(this, nodeId, field)
  }

  getChildren(id: string): Readonly<SceneNode>[] {
    const node = this.nodes.get(id)
    if (!node) return []
    return node.childIds
      .map((cid) => this.nodes.get(cid))
      .filter((n): n is SceneNode => n !== undefined)
  }

  isContainer(id: string): boolean {
    const node = this.nodes.get(id)
    return node ? CONTAINER_TYPES.has(node.type) : false
  }

  isDescendant(childId: string, ancestorId: string): boolean {
    return this.closest(childId, (node) => node.id === ancestorId) !== undefined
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

  getAbsolutePosition(id: string): Vector {
    const cached = this.absPosCache.get(id)
    if (cached) return cached

    const node = this.getNode(id)
    if (!node) return { x: 0, y: 0 }

    const result = getAbsolutePosition(node, this)
    this.absPosCache.set(id, result)
    return result
  }

  getAbsoluteBounds(id: string): Rect {
    const pos = this.getAbsolutePosition(id)
    const node = this.nodes.get(id)
    return {
      x: pos.x,
      y: pos.y,
      width: node?.width ?? 0,
      height: node?.height ?? 0
    }
  }
  /**
   * An ID no entity uses; `issued` also excludes IDs handed out earlier in the same creation.
   * A generator that returns more taken IDs than the graph holds must be repeating itself, so
   * it counts as exhausted then; a fixed cap would reject a sequence walking past a large import.
   */
  private generateEntityId(issued?: Set<string>): string {
    let limit = Infinity
    for (let attempt = 0; attempt < limit; attempt++) {
      const id = (this.importedIdGenerator ?? this.idGenerator)()
      if (this.isEntityIdTaken(id) || issued?.has(id)) {
        if (limit === Infinity) limit = this.entityIdCount() + (issued?.size ?? 0) + 1
        continue
      }
      issued?.add(id)
      return id
    }
    throw new Error('The ID generator only returned IDs that are in use')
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
    const { id, type, componentId } = { ...node, ...changes }
    this.indexInstance({ id, type, componentId })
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
    const parent = this.nodes.get(parentId)
    this.willChangeNode(parent)
    if (parent) this.appendChildId(parent, node.id)
    return this.registerNode(node, parentId)
  }
  createNodeWithId(
    id: string,
    type: NodeType,
    parentId: string | null,
    overrides: Partial<SceneNode> = {}
  ): Readonly<SceneNode> {
    const node = createDefaultNode(() => id, type, overrides)
    node.id = id
    const parent = parentId ? this.nodes.get(parentId) : undefined
    if (parent && !parent.childIds.includes(id)) {
      this.willChangeNode(parent)
      this.appendChildId(parent, id)
    }
    return this.registerNode(node, parentId)
  }

  /**
   * Adds a node built whole, such as one `createDefaultNode` made and a reader filled in, as the
   * last child of `parentId`, without copying it as `createNodeWithId` does. An empty id gets a
   * new one, as `createNode` gives; the node's `parentId` is set here.
   */
  adoptNode(node: SceneNode, parentId: string): Readonly<SceneNode> {
    if (!node.id) node.id = this.generateEntityId()
    const parent = this.nodes.get(parentId)
    if (parent && !parent.childIds.includes(node.id)) {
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

  runPreviewUpdates(fn: () => void, beforeUpdate?: NodePreviewObserver): void {
    this.previewMutationDepth++
    if (beforeUpdate) this.previewObservers.push(beforeUpdate)
    try {
      fn()
    } finally {
      if (beforeUpdate) this.previewObservers.pop()
      this.previewMutationDepth--
    }
  }
  preserveSourceMetadataDuring<T>(fn: () => T): T {
    this.sourceMetadataPreservationDepth++
    try {
      return fn()
    } finally {
      this.sourceMetadataPreservationDepth--
    }
  }
  get isPreservingSourceMetadata(): boolean {
    return this.sourceMetadataPreservationDepth > 0
  }

  applyImportedStateDuring<T>(fn: () => T, idGenerator?: () => string): T {
    const previousGenerator = this.importedIdGenerator
    this.importedIdGenerator = idGenerator ?? previousGenerator
    this.importedStateApplicationDepth++
    try {
      return this.preserveSourceMetadataDuring(fn)
    } finally {
      this.importedStateApplicationDepth--
      this.importedIdGenerator = previousGenerator
    }
  }

  get isApplyingImportedState(): boolean {
    return this.importedStateApplicationDepth > 0
  }

  /**
   * Lays out what the document already holds: a page as it loads, or again once its fonts
   * arrive. What this writes derives from the document; an edit's own layout is not this.
   */
  applyDerivedLayoutDuring(fn: () => void): void {
    this.derivedLayoutDepth++
    try {
      fn()
    } finally {
      this.derivedLayoutDepth--
    }
  }

  get isApplyingDerivedLayout(): boolean {
    return this.derivedLayoutDepth > 0
  }

  withLayoutMutations(fn: () => void): void {
    this.layoutMutationDepth++
    try {
      fn()
    } finally {
      this.layoutMutationDepth--
    }
  }
  get isApplyingLayout(): boolean {
    return this.layoutMutationDepth > 0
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
    if (this.previewMutationDepth > 0) {
      this.updateNodePreview(id, changes)
      return
    }

    const node = this.nodes.get(id)
    if (!node) return
    changes = stripUndefinedProps(styleDetachmentChanges(node, stripUndefinedProps(changes)))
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
    const { id } = node
    this.willChangeNode(node)
    // Include removed keys in cache invalidation and update notifications.
    if (absent.length) {
      changes = { ...changes }
      for (const key of absent) Reflect.set(changes, key, undefined)
    }

    // Only clear absPosCache when layout-affecting properties change.
    // Fills, strokes, effects, plugin data changes do NOT affect absolute position.
    const affectsLayout = Object.keys(changes).some((k) => SceneGraph.LAYOUT_AFFECTING_KEYS.has(k))
    if (affectsLayout) this.absPosCache.clear()
    this.placementChanged(node, Object.keys(changes))
    if ('componentId' in changes || 'type' in changes) this.reindexInstance(node, changes)
    this.noteResponsiveSource(changes)
    const keys = Object.keys(changes)
    writingNodes(() => {
      if (node.type === 'TEXT') invalidateTextCaches(node, changes)
      if (this.sourceMetadataPreservationDepth === 0 && !this.isApplyingLayout) {
        markSourceFieldsEdited(node, keys)
      }
    })
    if (changes.vectorNetwork) {
      changes = { ...changes, vectorNetwork: normalizeVectorNetwork(changes.vectorNetwork) }
    }
    changes = this.styleGivingWay(node, changes)
    const previous: Partial<SceneNode> = {}
    for (const key of Object.keys(changes)) Reflect.set(previous, key, Reflect.get(node, key))
    const applied = changes
    writingNodes(() => {
      Object.assign(node, applied)
      if (applied.fills) removeStaleBindings(node, 'fills', applied)
      if (applied.strokes) removeStaleBindings(node, 'strokes', applied)
      for (const key of absent) Reflect.deleteProperty(node, key)
    })
    relockNode(node)
    this.emitter.emit('node:updated', id, changes, previous)
  }

  private appendChildId(parent: SceneNode, childId: string): void {
    writingNodes(() => {
      const childIds = editableCopy(parent.childIds)
      childIds.push(childId)
      parent.childIds = childIds
    })
  }

  /** Puts `child` under `parent` at `index` of its child list. */
  private insertChildIdAt(parent: SceneNode, child: SceneNode, index: number): void {
    writingNodes(() => {
      const childIds = editableCopy(parent.childIds)
      childIds.splice(index, 0, child.id)
      parent.childIds = childIds
      child.parentId = parent.id
    })
  }

  reparentNode(nodeId: string, newParentId: string): void {
    const node = this.nodes.get(nodeId)
    if (!node || nodeId === this.rootId) return
    if (this.isDescendant(newParentId, nodeId)) return

    const oldParent = node.parentId ? this.nodes.get(node.parentId) : undefined
    const newParent = this.nodes.get(newParentId)
    if (!newParent) return
    if (node.parentId === newParentId) return

    const oldParentId = node.parentId
    this.willChangeNode(node)
    this.willChangeNode(oldParent)
    this.willChangeNode(newParent)
    this.absPosCache.clear()
    this.layerIndex.moved(nodeId)

    const oldParentWorld = this.parentWorldMatrix(oldParent)
    const newParentWorld = this.parentWorldMatrix(newParent)

    writingNodes(() => {
      if (oldParent) {
        oldParent.childIds = oldParent.childIds.filter((cid) => cid !== nodeId)
      }

      node.parentId = newParentId
      this.appendChildId(newParent, nodeId)

      if (isTranslationOnly(oldParentWorld) && isTranslationOnly(newParentWorld)) {
        node.x += oldParentWorld[2] - newParentWorld[2]
        node.y += oldParentWorld[5] - newParentWorld[5]
      } else {
        const world = Matrix.multiply(oldParentWorld, getNodeLocalMatrix(node))
        const local = localTransformFromWorld(node, world, newParentWorld)
        if (local) Object.assign(node, local)
      }
    })

    this.emitter.emit('node:reparented', nodeId, oldParentId, newParentId)
  }

  private parentWorldMatrix(parent: SceneNode | undefined): Mat3 {
    return getParentWorldMatrix(parent, this)
  }

  reorderChild(nodeId: string, parentId: string, insertIndex: number): void {
    const node = this.nodes.get(nodeId)
    if (!node) return

    const previousParentId = node.parentId
    const oldParent = previousParentId ? this.nodes.get(previousParentId) : undefined
    const newParent = this.nodes.get(parentId)
    if (!newParent || this.isDescendant(parentId, nodeId)) return
    this.willChangeNode(node)
    this.willChangeNode(oldParent)
    this.willChangeNode(newParent)

    // Remove from old parent
    if (oldParent) {
      writingNodes(() => {
        oldParent.childIds = oldParent.childIds.filter((cid) => cid !== nodeId)
      })
    }

    // If same parent, adjust index since we removed the item
    let idx = insertIndex
    if (
      oldParent === newParent &&
      idx > (!oldParent.childIds.includes(nodeId) ? idx : oldParent.childIds.length)
    ) {
      // Already removed above, no adjustment needed
    }

    this.absPosCache.clear()
    this.layerIndex.moved(nodeId)
    idx = Math.min(idx, newParent.childIds.length)
    this.insertChildIdAt(newParent, node, idx)

    this.emitter.emit('node:reordered', nodeId, parentId, idx, previousParentId)
  }

  insertChildAt(childId: string, parentId: string, index: number): void {
    const node = this.nodes.get(childId)
    const newParent = this.nodes.get(parentId)
    if (!node || !newParent || childId === parentId || this.isDescendant(parentId, childId)) return
    const previousParentId = node.parentId
    const oldParent = previousParentId ? this.nodes.get(previousParentId) : undefined
    this.willChangeNode(node)
    this.willChangeNode(oldParent)
    this.willChangeNode(newParent)
    writingNodes(() => {
      if (oldParent) {
        oldParent.childIds = oldParent.childIds.filter((id) => id !== childId)
      }
      newParent.childIds = newParent.childIds.filter((id) => id !== childId)
    })
    this.insertChildIdAt(newParent, node, index)
    this.clearAbsPosCache()
    this.layerIndex.moved(childId)
    this.emitter.emit('node:reordered', childId, parentId, index, previousParentId)
  }

  deleteNode(id: string): void {
    const node = this.nodes.get(id)
    if (!node || id === this.rootId) return
    this.willChangeNode(node)

    if (node.parentId) {
      const parent = this.nodes.get(node.parentId)
      this.willChangeNode(parent)
      if (parent) {
        writingNodes(() => {
          parent.childIds = parent.childIds.filter((cid) => cid !== id)
        })
      }
    }

    for (const childId of Array.from(node.childIds)) {
      this.deleteNode(childId)
    }

    if (node.type === 'INSTANCE' && node.componentId) {
      this.instanceIndex.get(node.componentId)?.delete(id)
    }
    this.nodes.delete(id)
    this.layerIndex.moved(id)
    this.emitter.emit('node:deleted', id, node.parentId)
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

  private cloneSubtree(
    sourceId: string,
    parentId: string,
    overrides: Partial<SceneNode>,
    ids: Map<string, string>
  ): SceneNode | null {
    const src = this.nodes.get(sourceId)
    if (!src) return null

    const props = cloneNodeProps(src, null)
    // Null out Figma source identifiers so the clone is treated as local.
    // `as SourceMetadata` required: cloneNodeProps returns Partial<SceneNode>,
    // so props.source is SourceMetadata | undefined, but we know it's always set.
    props.source = { ...(props.source as SourceMetadata), id: null, orderKey: null }
    const clone = this.createNode(src.type, parentId, { ...props, ...overrides })
    ids.set(src.id, clone.id)

    for (const childId of src.childIds) {
      this.cloneSubtree(childId, clone.id, {}, ids)
    }

    return clone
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
export * from './responsive'
export * from './shader'
