import { compact, isEqual, uniq } from 'es-toolkit'

import {
  cloneInstanceOverrideState,
  createSceneMutationImpact,
  recordSceneMutations,
  type FigmaSourcePayload,
  type SceneGraph,
  type SceneNode,
  type SourceMetadata,
  type Variable,
  type VariableCollection
} from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'
import { computeAllLayouts } from '#core/layout'

import {
  diffFields,
  OUTSIDE_HISTORY_FIELDS,
  withFields,
  withoutFields,
  type FieldChanges,
  type Side
} from './diff'
import { liveNodes, type NodeLookup } from './lookup'

/**
 * What an edit changed on a layer that is there on both sides. The note of what a `.fig` file held
 * is compared on its own, and the payload in it on its own again: marking a field edited then
 * records that mark, not the layer's whole `.fig` record.
 */
interface LayerUpdate {
  id: string
  fields: FieldChanges<SceneNode> | null
  source: FieldChanges<SourceMetadata> | null
  fig: FieldChanges<FigmaSourcePayload> | null
}

/** The layers a parent holds. */
type ChildList = Pick<SceneNode, 'id' | 'childIds'>

/** A variable or collection on each side of an edit, null where there is none. */
type RecordChange<T> = Record<Side, T | null> & { id: string }

/**
 * What one edit did to the document, on any page. It holds copies of the layers, variables and
 * collections the edit touched and nothing else, so an undo step costs what the edit cost and not
 * the size of the document. Lists of layers have parents before what they hold.
 */
export interface DocumentChange {
  /** The page the edit ran on, which a review of it shows. */
  pageId: string
  /** The pages it changed layers of, laid out again on undo and redo. */
  pageIds: string[]
  /** The layers it made, as it left them. */
  created: SceneNode[]
  /** The layers it removed, as they were. */
  deleted: SceneNode[]
  /** The other layers it changed, but for what they hold. */
  updated: LayerUpdate[]
  /** The parents that hold other layers, or the same in another order. */
  children: Record<Side, ChildList[]>
  collections: RecordChange<VariableCollection>[]
  variables: RecordChange<Variable>[]
}

/** Fields compared on their own, or never: child lists, source metadata, comments and reviews. */
const NESTED_FIELDS: ReadonlySet<PropertyKey> = new Set<PropertyKey>([
  'childIds',
  'parentId',
  'source',
  ...OUTSIDE_HISTORY_FIELDS
])
const SOURCE_PAYLOAD: ReadonlySet<keyof SourceMetadata> = new Set(['fig'])

/** The update, or null when all three of its parts are. */
const unlessEmpty = (update: LayerUpdate): LayerUpdate | null =>
  update.fields || update.source || update.fig ? update : null

const diffLayer = (id: string, previous: SceneNode, current: SceneNode) =>
  unlessEmpty({
    id,
    fields: diffFields(previous, current, NESTED_FIELDS),
    source: diffFields(previous.source, current.source, SOURCE_PAYLOAD),
    fig: diffFields(previous.source.fig, current.source.fig)
  })

function restoreLayer(graph: SceneGraph, { id, fields, source, fig }: LayerUpdate, side: Side) {
  const layer = graph.getNode(id)
  if (!layer) return
  const changes = structuredClone(fields?.[side].values ?? {})
  if (source || fig) {
    const payload = withFields(layer.source.fig, fig?.[side])
    changes.source = { ...withFields(layer.source, source?.[side]), fig: payload }
  }
  graph.restoreNodeProperties(id, changes, fields?.[side].missing ?? [])
}

/**
 * A layer as it is now. Its values can be shared with it, since a change replaces them; only what
 * the graph writes into needs a copy, which is its children, its source and its overrides.
 */
function captureNode(node: SceneNode): SceneNode {
  const { source, instanceOverrides } = node
  return {
    ...node,
    childIds: [...node.childIds],
    source: { ...source, fig: { ...source.fig, rawNodeFields: { ...source.fig.rawNodeFields } } },
    instanceOverrides: cloneInstanceOverrideState(instanceOverrides)
  }
}

/**
 * A layer and its ancestors, nearest first. Like `SceneGraph.closest`, the walk visits at most as
 * many layers as there are, so a parent cycle in bad data cannot hang it.
 */
function* lineage(nodes: NodeLookup, id: string): Generator<SceneNode> {
  let node = nodes.get(id)
  for (let steps = 0; node && steps < nodes.size; steps++) {
    yield node
    node = node.parentId ? nodes.get(node.parentId) : undefined
  }
}

function pageOf(nodes: NodeLookup, id: string): string | null {
  for (const node of lineage(nodes, id)) if (node.type === 'CANVAS') return node.id
  return null
}

function depthIn(nodes: NodeLookup, id: string): number {
  let depth = 0
  for (const node of lineage(nodes, id)) if (node.parentId) depth++
  return depth
}

/** Notes in a change what became of a layer: `before` is a copy, and `now` the layer itself. */
function recordLayer(
  { children, created, deleted, updated }: DocumentChange,
  id: string,
  { before, now }: { before: SceneNode | undefined; now: SceneNode | undefined }
): void {
  if (!isEqual(before?.childIds ?? [], now?.childIds ?? [])) {
    if (before) children.before.push({ id, childIds: before.childIds })
    if (now) children.after.push({ id, childIds: [...now.childIds] })
  }
  if (before && now) updated.push(...compact([diffLayer(id, before, now)]))
  else if (before) deleted.push(before)
  else if (now) created.push(captureNode(now))
}

function diffRecords<T>(past: ReadonlyMap<string, T>, live: ReadonlyMap<string, T>) {
  const changes: RecordChange<T>[] = []
  for (const id of new Set([...past.keys(), ...live.keys()])) {
    const before = past.get(id) ?? null
    const after = live.get(id) ?? null
    if (!isEqual(before, after)) changes.push({ id, before, after: structuredClone(after) })
  }
  return changes
}

/** Restores records in place where they exist, as views may hold them, as atomic tools do. */
function restoreRecords<T extends object>(
  target: Map<string, T>,
  changes: RecordChange<T>[],
  side: Side
): void {
  for (const change of changes) {
    const value = change[side]
    const existing = target.get(change.id)
    if (!value) {
      target.delete(change.id)
    } else if (existing) {
      for (const key of Object.keys(existing)) {
        if (!Object.hasOwn(value, key)) Reflect.deleteProperty(existing, key)
      }
      Object.assign(existing, structuredClone(value))
    } else {
      target.set(change.id, structuredClone(value))
    }
  }
}

/**
 * The layers an edit touches, as they were before it. Those it creates were nowhere, so they are
 * never copied, also when they are in an artboard that is.
 */
class EarlierLayers {
  readonly copies = new Map<string, SceneNode>()
  private readonly created = new Set<string>()
  private readonly artboards = new Set<string>()

  constructor(private readonly graph: SceneGraph) {}

  noteCreated(id: string): void {
    this.created.add(id)
  }

  /** Whether it is known how a layer was, or that it was not there. */
  knows(id: string): boolean {
    return this.copies.has(id) || this.created.has(id)
  }

  /**
   * Copies a layer that is about to change, with all of the artboard it is in and the page
   * itself, but not the other artboards: copying a page of a hundred thousand layers takes a
   * second. The whole artboard is there for changes to its layers that observers don't hear of.
   */
  keep(layer: SceneNode): void {
    if (this.knows(layer.id)) return
    const around = [...lineage(liveNodes(this.graph), layer.id)]
    const depth = around.findIndex(({ type }) => type === 'CANVAS')
    if (depth !== -1) this.copy(around[depth])
    if (depth > 0) this.copyArtboard(around[depth - 1].id)
    this.copy(layer)
  }

  private copy(layer: SceneNode): void {
    if (!this.knows(layer.id)) this.copies.set(layer.id, captureNode(layer))
  }

  private copyArtboard(rootId: string): void {
    if (this.artboards.has(rootId)) return
    this.artboards.add(rootId)
    // It grows as it is gone through, and has each layer once even if bad data has a cycle.
    const ids = new Set([rootId])
    for (const id of ids) {
      const layer = this.graph.getNode(id)
      if (!layer) continue
      this.copy(layer)
      for (const childId of layer.childIds) ids.add(childId)
    }
  }
}

/**
 * Records an edit, from now until the function it returns is called, which gives the change. Call
 * that one also when the edit fails, or the recording goes on.
 */
export function captureDocumentChange(graph: SceneGraph, pageId: string): () => DocumentChange {
  const earlier = new EarlierLayers(graph)
  const captured = earlier.copies
  const variables = structuredClone(graph.variables)
  const collections = structuredClone(graph.variableCollections)
  const impact = createSceneMutationImpact()
  const unbindEvents = recordSceneMutations(graph, impact)
  const unobserve = graph.observeNodeChanges({
    created: ({ id }) => earlier.noteCreated(id),
    before: (layer) => earlier.keep(layer)
  })

  return () => {
    unobserve()
    unbindEvents()
    const change: DocumentChange = {
      pageId,
      pageIds: [],
      created: [],
      deleted: [],
      updated: [],
      children: { before: [], after: [] },
      variables: diffRecords(variables, graph.variables),
      collections: diffRecords(collections, graph.variableCollections)
    }
    const pageIds = new Set<string>()
    const { changedNodeIds, previousParentIds, currentParentIds } = impact
    for (const id of uniq([...changedNodeIds, ...previousParentIds, ...currentParentIds])) {
      // Of a layer that changed without a word to observers, nothing is known to go back to.
      if (!earlier.knows(id)) continue
      recordLayer(change, id, { before: captured.get(id), now: graph.getNode(id) })
      for (const page of [pageOf(captured, id), pageOf(liveNodes(graph), id)])
        if (page) pageIds.add(page)
    }
    change.pageIds = [...pageIds]
    const byDepth = (nodes: NodeLookup) => (a: { id: string }, b: { id: string }) =>
      depthIn(nodes, a.id) - depthIn(nodes, b.id)
    change.created.sort(byDepth(liveNodes(graph)))
    change.children.after.sort(byDepth(liveNodes(graph)))
    change.deleted.sort(byDepth(captured))
    change.children.before.sort(byDepth(captured))
    return change
  }
}

/** A change without some fields of a layer, for what another edit records, like typed text. */
export function withoutLayerFields(
  change: DocumentChange,
  layerId: string,
  fields: ReadonlySet<PropertyKey>
): DocumentChange {
  const updated = change.updated.flatMap((update) => {
    if (update.id !== layerId || !update.fields) return [update]
    return unlessEmpty({ ...update, fields: withoutFields(update.fields, fields) }) ?? []
  })
  return { ...change, updated }
}

export function isEmptyDocumentChange(change: DocumentChange): boolean {
  const { created, deleted, updated, children, variables, collections } = change
  const parts = [created, deleted, updated, ...Object.values(children), variables, collections]
  return parts.every((part) => part.length === 0)
}

/** Gives a parent its children, in order, moving those that are elsewhere. */
function placeChildren(graph: SceneGraph, { id, childIds }: ChildList): void {
  childIds.forEach((childId, index) => {
    if (graph.getNode(id)?.childIds[index] !== childId) graph.insertChildAt(childId, id, index)
  })
}

/**
 * Undoes a change, or does it again, in a graph that is as the other side of it left it. A graph
 * with some of the document only, such as a page, gets what there is a place for in it.
 */
export function applyDocumentChange(graph: SceneGraph, change: DocumentChange, side: Side): void {
  const restored = side === 'before' ? change.deleted : change.created
  const removed = side === 'before' ? change.created : change.deleted
  restoreRecords(graph.variableCollections, change.collections, side)
  restoreRecords(graph.variables, change.variables, side)
  graph.preserveSourceMetadataDuring(() => {
    for (const node of restored) {
      const { parentId, childIds: _childIds, ...fields } = structuredClone(node)
      if (!parentId || !graph.getNode(parentId)) continue
      graph.createNode(node.type, parentId, { ...fields, childIds: [] })
    }
    // From the top down, so that no layer goes into one that it still holds.
    for (const list of change.children[side]) placeChildren(graph, list)
    // Deleting a layer deletes what it holds, so what stays had to be moved out first.
    for (const { id } of removed) graph.deleteNode(id)
    for (const update of change.updated) restoreLayer(graph, update, side)
  })
  graph.clearAbsPosCache()
}

/** Replays a change in the live document. It may concern a page that is not open. */
export function restoreDocumentChange(
  ctx: EditorContext,
  change: DocumentChange,
  side: Side
): void {
  applyDocumentChange(ctx.graph, change, side)
  const pageIds = new Set(change.pageIds)
  // Bound values follow their variables, so the page on screen is laid out again.
  if (change.variables.length > 0) pageIds.add(ctx.state.currentPageId)
  for (const pageId of pageIds) {
    if (ctx.graph.getNode(pageId)) computeAllLayouts(ctx.graph, pageId)
  }
  if (pageIds.has(ctx.state.currentPageId)) {
    ctx.setSelectedIds(new Set())
    ctx.state.hoveredNodeId = null
  }
  ctx.requestRender()
}

/**
 * Records `change` as one undo step: redo applies it and selects `after`, undo puts it back and
 * selects `before`.
 */
export function pushDocumentChange(
  ctx: EditorContext,
  label: string,
  change: DocumentChange,
  before: ReadonlySet<string>,
  after: ReadonlySet<string>
): void {
  ctx.undo.push({
    label,
    forward: () => {
      restoreDocumentChange(ctx, change, 'after')
      ctx.setSelectedIds(new Set(after))
    },
    inverse: () => {
      restoreDocumentChange(ctx, change, 'before')
      ctx.setSelectedIds(new Set(before))
    }
  })
}
