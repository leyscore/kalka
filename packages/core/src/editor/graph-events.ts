import {
  TRANSFORM_FIELDS,
  type SceneGraph,
  type SceneGraphEvents,
  type SceneNode
} from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'

import type { ResponsiveSync } from './responsive-sync'

type NodeFields = Partial<SceneNode>
type FieldName = keyof SceneNode

/** What of a renderer graph events make stale; tests provide a double of just this. */
export type GraphEventRenderer = Pick<
  SkiaRenderer,
  'invalidateVectorPath' | 'invalidateNodePicture'
>

type GraphEventOptions = {
  getGraph: () => SceneGraph
  getRenderers: () => Iterable<GraphEventRenderer>
  scheduleComponentSync: (nodeId: string) => void
  /** Breakpoint artboards follow their primary's edits; see `responsive-sync.ts`. */
  responsive?: ResponsiveSync
  requestRender: () => void
  emitEditorEvent: <Name extends keyof SceneGraphEvents>(
    event: Name,
    ...args: Parameters<SceneGraphEvents[Name]>
  ) => void
}

/** The fields a layer's cached paths are made from. */
const PATH_FIELDS = new Set<FieldName>(['vectorNetwork', 'fillGeometry', 'strokeGeometry'])
/** The fields that only move a layer: while it is dragged, its picture is drawn elsewhere as is. */
const PLACE_FIELDS = new Set<FieldName>([...TRANSFORM_FIELDS, 'parentId'])

export type RendererInvalidation = {
  geometryCache: boolean
  nodePicture: boolean
}

/** What a renderer kept of a layer that a change to it makes stale. */
export function rendererInvalidationForChanges(
  changes: NodeFields,
  { preview }: { preview: boolean }
): RendererInvalidation {
  const fields = Object.keys(changes) as FieldName[]
  return {
    geometryCache: fields.some((field) => PATH_FIELDS.has(field)),
    nodePicture: !preview || fields.some((field) => !PLACE_FIELDS.has(field))
  }
}

/**
 * Keeps the editor in step with its document: each change to a layer drops what renderers kept
 * of it, goes on to the editor's own listeners, and has the components and the breakpoints that
 * follow the layer updated.
 */
export function createGraphEventSubscription(options: GraphEventOptions) {
  const { getGraph, getRenderers, scheduleComponentSync, responsive, emitEditorEvent } = options
  let unsubscribe: (() => void) | undefined
  let isRenderQueued = false

  /**
   * A layout pass or a page's layers loading updates many layers at once, and each render
   * request bumps reactive versions; the batch asks for one render after it, before the next
   * frame draws.
   */
  function requestRender() {
    const { isApplyingLayout, isApplyingImportedState } = getGraph()
    if (!isApplyingLayout && !isApplyingImportedState) return options.requestRender()
    if (isRenderQueued) return
    isRenderQueued = true
    queueMicrotask(() => {
      isRenderQueued = false
      options.requestRender()
    })
  }

  function repaint(id: string, changes: NodeFields, preview: boolean) {
    const stale = rendererInvalidationForChanges(changes, { preview })
    const fields = Object.keys(changes) as FieldName[]
    for (const renderer of getRenderers()) {
      if (stale.geometryCache) renderer.invalidateVectorPath(id)
      if (stale.nodePicture) renderer.invalidateNodePicture(id, fields)
    }
  }

  function repaintAll(ids: Iterable<string>) {
    for (const renderer of getRenderers()) for (const id of ids) renderer.invalidateNodePicture(id)
  }

  /** A layer came, went or changed place. */
  function restructured(id: string) {
    repaintAll([id])
    scheduleComponentSync(id)
    requestRender()
  }

  function subscribeToGraph() {
    unsubscribe?.()
    responsive?.indexDocument()
    unsubscribe = getGraph().onNodeEvents({
      fontsChanged: (family) => emitEditorEvent('fonts:changed', family),
      styleGaveWay: (id, previous) => emitEditorEvent('node:styleGaveWay', id, previous),
      previewUpdated: (id, changes, previous) => {
        repaint(id, changes, true)
        emitEditorEvent('node:previewUpdated', id, changes, previous)
      },
      updated: (id, changes, previous) => {
        repaint(id, changes, false)
        emitEditorEvent('node:updated', id, changes, previous)
        responsive?.onUpdated(id, changes, previous)
        scheduleComponentSync(id)
        requestRender()
      },
      // Layers read from the document's file: nothing is drawn of them yet, and components and
      // breakpoints follow edits only.
      loaded: (ids, parentIds) => {
        emitEditorEvent('nodes:loaded', ids, parentIds)
        repaintAll(parentIds)
        requestRender()
      },
      created: (node) => {
        emitEditorEvent('node:created', node)
        restructured(node.id)
        responsive?.onCreated(node)
      },
      // A layer that leaves a component, deleted or moved out, changes the component it left;
      // the parent it had finds that component when the sync runs.
      deleted: (id, parentId) => {
        emitEditorEvent('node:deleted', id, parentId)
        restructured(id)
        responsive?.onDeleted(id, parentId)
        if (parentId) scheduleComponentSync(parentId)
      },
      reparented: (id, from, to) => {
        emitEditorEvent('node:reparented', id, from, to)
        restructured(id)
        responsive?.onReparented(id, from, to)
        if (from) scheduleComponentSync(from)
      },
      reordered: (id, parentId, index, from) => {
        emitEditorEvent('node:reordered', id, parentId, index, from)
        restructured(id)
        responsive?.onReordered(id, parentId, index, from)
        if (from && from !== parentId) scheduleComponentSync(from)
      }
    })
  }

  function unsubscribeFromGraph() {
    unsubscribe?.()
    unsubscribe = undefined
  }

  return { subscribeToGraph, unsubscribeFromGraph }
}
