import { isEqual } from 'es-toolkit'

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

import { diffFields, OUTSIDE_HISTORY_FIELDS, type FieldChanges } from './diff'

type Side = 'before' | 'after'

/**
 * The fields an edit changed on a layer that exists on both sides. Source metadata is compared
 * a level down and its `.fig` payload a level below that, so marking a field edited keeps that
 * change rather than the layer's whole `.fig` record.
 */
interface LayerUpdate {
  id: string
  fields: FieldChanges<SceneNode> | null
  source: FieldChanges<SourceMetadata> | null
  fig: FieldChanges<FigmaSourcePayload> | null
}

/** A parent's children in one state, listed parents first. */
interface ChildList {
  id: string
  childIds: string[]
}

/** A variable or collection on each side of an edit; `null` on the side it does not exist. */
interface RecordChange<T> {
  id: string
  before: T | null
  after: T | null
}

/**
 * What one edit did to the document: copies of only the layers, variables, and collections it
 * created, deleted, or changed, on any page, so an undo step costs what the edit touched rather
 * than a copy of the document.
 */
export interface DocumentChange {
  /** The page the edit ran on, which a review of it shows. */
  pageId: string
  /** Pages whose layers the edit changed, laid out again when it is undone or redone. */
  pageIds: string[]
  /** Layers as the edit left them, parents first. */
  created: SceneNode[]
  /** Layers as they were before the edit removed them, parents first. */
  deleted: SceneNode[]
  /** Fields the edit changed on layers that exist in both states, children aside. */
  updated: LayerUpdate[]
  /** Child lists that differ between the states, each side's parents first. */
  children: Record<Side, ChildList[]>
  variables: RecordChange<Variable>[]
  collections: RecordChange<VariableCollection>[]
}

/** Layers by id: the live graph's, or those captured before the edit. */
type Lookup = Pick<ReadonlyMap<string, SceneNode>, 'get' | 'size'>

/** Fields compared on their own, or never: child lists, source metadata, comments and reviews. */
const NESTED_FIELDS: ReadonlySet<PropertyKey> = new Set<PropertyKey>([
  'childIds',
  'parentId',
  'source',
  ...OUTSIDE_HISTORY_FIELDS
])
const SOURCE_PAYLOAD: ReadonlySet<keyof SourceMetadata> = new Set(['fig'])

function diffLayer(id: string, previous: SceneNode, current: SceneNode): LayerUpdate | null {
  const update: LayerUpdate = {
    id,
    fields: diffFields(id, previous, current, NESTED_FIELDS),
    source: diffFields(id, previous.source, current.source, SOURCE_PAYLOAD),
    fig: diffFields(id, previous.source.fig, current.source.fig)
  }
  return update.fields || update.source || update.fig ? update : null
}

function withChanges<T extends object>(value: T, changes: FieldChanges<T> | null, side: Side): T {
  if (!changes) return value
  const result = { ...value, ...structuredClone(changes[side]) }
  for (const key of changes.absent[side]) Reflect.deleteProperty(result, key)
  return result
}

function restoreLayer(graph: SceneGraph, update: LayerUpdate, side: Side): void {
  const node = graph.getNode(update.id)
  if (!node) return
  const changes: Partial<SceneNode> = update.fields ? structuredClone(update.fields[side]) : {}
  if (update.source || update.fig) {
    changes.source = {
      ...withChanges(node.source, update.source, side),
      fig: withChanges(node.source.fig, update.fig, side)
    }
  }
  graph.restoreNodeProperties(update.id, changes, update.fields?.absent[side] ?? [])
}

/**
 * A copy that keeps the layer's values as they are now. Values are replaced, never written into
 * (`materialize-instance.ts` in `@kalka/fig`), so sharing them is safe; the graph edits
 * child lists, source metadata, and override maps in place, so those are copied.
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

/** Copies a layer and what it holds, those not copied yet. */
function captureSubtree(graph: SceneGraph, rootId: string, captured: Map<string, SceneNode>): void {
  const stack = [rootId]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    const node = graph.getNode(id)
    if (!node) continue
    if (!captured.has(id)) captured.set(id, captureNode(node))
    stack.push(...node.childIds)
  }
}

/**
 * A layer and its ancestors, nearest first. Like `SceneGraph.closest`, the walk visits at most as
 * many layers as there are, so a parent cycle in bad data cannot hang it.
 */
function* lineage(nodes: Lookup, id: string): Generator<SceneNode> {
  let node = nodes.get(id)
  for (let steps = 0; node && steps < nodes.size; steps++) {
    yield node
    node = node.parentId ? nodes.get(node.parentId) : undefined
  }
}

function pageOf(nodes: Lookup, id: string): string | null {
  for (const node of lineage(nodes, id)) if (node.type === 'CANVAS') return node.id
  return null
}

function depthIn(nodes: Lookup, id: string): number {
  let depth = 0
  for (const node of lineage(nodes, id)) if (node.parentId) depth++
  return depth
}

/** Adds one touched layer to the change, given its state on each side, if it has one. */
function recordLayer(
  change: DocumentChange,
  id: string,
  previous: SceneNode | undefined,
  current: SceneNode | undefined
): void {
  if (previous && !isEqual(previous.childIds, current?.childIds ?? [])) {
    change.children.before.push({ id, childIds: previous.childIds })
  }
  if (current && !isEqual(current.childIds, previous?.childIds ?? [])) {
    change.children.after.push({ id, childIds: [...current.childIds] })
  }
  // Both sides are kept as `captureNode` keeps them, and copied when they are put back.
  if (!previous) {
    if (current) change.created.push(captureNode(current))
  } else if (!current) {
    change.deleted.push(previous)
  } else {
    const update = diffLayer(id, previous, current)
    if (update) change.updated.push(update)
  }
}

function diffRecords<T>(previous: Map<string, T>, current: Map<string, T>): RecordChange<T>[] {
  const ids = new Set([...previous.keys(), ...current.keys()])
  return [...ids].flatMap((id) => {
    const before = previous.get(id) ?? null
    const after = current.get(id) ?? null
    return isEqual(before, after) ? [] : [{ id, before, after: structuredClone(after) }]
  })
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
 * Copies what an edit is about to change, the first time it touches it: the whole top-level
 * layer a touched layer sits in, an artboard as a rule, with the page that holds it. Values
 * written into another layer of that artboard in place are then kept too. A page or the
 * document node is copied alone, its child list included.
 *
 * The page an edit ran on used to be copied whole before the edit began, so adding one
 * artboard to a page of a hundred thousand layers copied them all, a second each time.
 */
function captureTouched(
  graph: SceneGraph,
  node: SceneNode,
  captured: Map<string, SceneNode>,
  roots: Set<string>
): void {
  let top: SceneNode | undefined
  let page: SceneNode | undefined
  for (const ancestor of lineage(graph.nodes, node.id)) {
    if (ancestor.type === 'CANVAS') {
      page = ancestor
      break
    }
    top = ancestor
  }
  if (page && !captured.has(page.id)) captured.set(page.id, captureNode(page))
  if (page && top && !roots.has(top.id)) {
    roots.add(top.id)
    captureSubtree(graph, top.id, captured)
  }
  if (!captured.has(node.id)) captured.set(node.id, captureNode(node))
}

/**
 * Starts recording an edit made from `pageId`. Call the returned function once the edit is
 * done, also when it failed, to stop recording and get what the edit changed.
 *
 * Layers are copied as the edit is about to change them, {@link captureTouched}, so recording
 * costs what the edit touches rather than the size of the page.
 */
export function captureDocumentChange(graph: SceneGraph, pageId: string): () => DocumentChange {
  const captured = new Map<string, SceneNode>()
  const roots = new Set<string>()
  const created = new Set<string>()
  const variables = structuredClone(graph.variables)
  const collections = structuredClone(graph.variableCollections)
  const impact = createSceneMutationImpact()
  const unbindEvents = recordSceneMutations(graph, impact)
  const unobserve = graph.observeNodeChanges({
    created: (node) => created.add(node.id),
    before: (node) => {
      if (captured.has(node.id) || created.has(node.id)) return
      captureTouched(graph, node, captured, roots)
    }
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
    const touched = new Set([
      ...impact.changedNodeIds,
      ...impact.previousParentIds,
      ...impact.currentParentIds
    ])
    for (const id of touched) {
      const previous = captured.get(id)
      // A layer changed without telling observers has no state to go back to.
      if (!previous && !created.has(id)) continue
      const current = graph.getNode(id)
      recordLayer(change, id, previous, current)
      for (const page of [pageOf(captured, id), pageOf(graph.nodes, id)])
        if (page) pageIds.add(page)
    }
    change.pageIds = [...pageIds]
    const byDepth = (nodes: Lookup) => (a: { id: string }, b: { id: string }) =>
      depthIn(nodes, a.id) - depthIn(nodes, b.id)
    change.created.sort(byDepth(graph.nodes))
    change.children.after.sort(byDepth(graph.nodes))
    change.deleted.sort(byDepth(captured))
    change.children.before.sort(byDepth(captured))
    return change
  }
}

/**
 * The change without some fields of one layer, such as the text a person is typing into it,
 * which their own edit records when it ends.
 */
export function withoutLayerFields(
  change: DocumentChange,
  nodeId: string,
  fields: ReadonlySet<PropertyKey>
): DocumentChange {
  const updated = change.updated.flatMap((update) => {
    if (update.id !== nodeId || !update.fields) return [update]
    const { before, after, absent } = update.fields
    const keep = (side: Partial<SceneNode>) =>
      Object.fromEntries(Object.entries(side).filter(([key]) => !fields.has(key)))
    const kept = {
      id: update.fields.id,
      before: keep(before),
      after: keep(after),
      absent: {
        before: absent.before.filter((key) => !fields.has(key)),
        after: absent.after.filter((key) => !fields.has(key))
      }
    }
    const next = { ...update, fields: Object.keys(kept.after).length > 0 ? kept : null }
    return next.fields || next.source || next.fig ? [next] : []
  })
  return { ...change, updated }
}

export function isEmptyDocumentChange(change: DocumentChange): boolean {
  return (
    change.created.length === 0 &&
    change.deleted.length === 0 &&
    change.updated.length === 0 &&
    change.children.before.length === 0 &&
    change.children.after.length === 0 &&
    change.variables.length === 0 &&
    change.collections.length === 0
  )
}

/**
 * Puts what an edit touched back as it was on one side of it. The graph must be as the other
 * side left it; what the edit did not touch is left alone. A graph that
 * holds only part of the document, such as one page, gets the part of the change it has room
 * for.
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
    // Parents come first, so a layer never moves under one of its own descendants.
    for (const { id, childIds } of change.children[side]) {
      for (const [index, childId] of childIds.entries()) {
        if (graph.getNode(id)?.childIds[index] !== childId) graph.insertChildAt(childId, id, index)
      }
    }
    // Layers that survive have moved out of the removed ones by now.
    for (const node of removed) graph.deleteNode(node.id)
    for (const update of change.updated) restoreLayer(graph, update, side)
  })
  graph.clearAbsPosCache()
}

/** Undoes or redoes an edit in the editor, whichever page is on screen. */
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
