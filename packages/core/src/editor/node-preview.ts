import { isEqual, pick } from 'es-toolkit'

import type { SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from './capabilities'
import type { EditorContext } from './types'

type NodeFields = Partial<SceneNode>

export interface NodePreview {
  readonly closed: boolean
  update: (id: string, changes: NodeFields) => void
  commit: () => void
  cancel: () => void
}

/** What a preview has changed on one layer. */
interface TouchedNode {
  /** The fields it changed, as they were. */
  before: NodeFields
  /** Only layout moved the layer: the person did not edit it. */
  byLayout: boolean
}

const copyFields = (node: SceneNode, like: NodeFields): NodeFields =>
  structuredClone(pick(node, Object.keys(like) as (keyof SceneNode)[]))

/** Editor events that end a preview: its layers are no longer the ones being edited. */
const INTERRUPTIONS = ['selection:changed', 'page:changed', 'graph:replaced'] as const

/**
 * An edit shown before it is kept, such as a number being dragged. It remembers all the layers that
 * moved with it.
 */
export function createNodePreviewActions(
  ctx: EditorContext,
  updateNode: (id: string, changes: NodeFields) => void
) {
  let open: NodePreview | null = null

  function cancelNodePreviews() {
    open?.cancel()
  }

  function beginNodePreview(label = 'Update'): NodePreview {
    cancelNodePreviews()
    const { graph } = ctx
    const touched = new Map<string, TouchedNode>()
    /** The layers updated here, which stay to be checked even when nothing on them changed. */
    const targets = new Set<string>()
    let closed = false
    let releaseInteraction: (() => void) | undefined

    /** Remembers the fields about to change, the first time each one does. */
    function remember(node: SceneNode, changes: NodeFields) {
      const entry = touched.get(node.id) ?? { before: {}, byLayout: true }
      entry.byLayout &&= graph.isApplyingLayout || graph.isApplyingDerivedLayout
      for (const field of Object.keys(changes) as (keyof SceneNode)[])
        if (!Object.hasOwn(entry.before, field))
          Reflect.set(entry.before, field, structuredClone(node[field]))
      touched.set(node.id, entry)
    }

    /** Runs a step of the edit, giving the whole edit up when a layer turns out read-only. */
    function orCancel(step: () => void) {
      try {
        step()
      } catch (error) {
        cancel()
        throw error
      }
    }

    function update(id: string, changes: NodeFields) {
      if (closed || graph !== ctx.graph || !graph.getNode(id)) return
      targets.add(id)
      releaseInteraction ??= ctx.beginInteractiveEdit()
      orCancel(() => {
        assertNodeEditable(graph, id)
        graph.runPreviewUpdates(() => updateNode(id, changes), remember)
        ctx.requestRepaint()
      })
    }

    function close() {
      closed = true
      for (const stop of listeners) stop()
      releaseInteraction?.()
      if (open === preview) open = null
    }

    function commit() {
      if (closed) return
      orCancel(() => {
        for (const id of targets) assertNodeEditable(graph, id)
      })
      const edits = [...touched].flatMap(([id, { before, byLayout }]) => {
        const node = graph.getNode(id)
        if (!node) return []
        const after = copyFields(node, before)
        return isEqual(before, after) ? [] : [{ id, byLayout, before, after }]
      })
      close()
      if (edits.length === 0) {
        if (touched.size > 0) ctx.requestRender()
        return
      }
      const write = (state: 'before' | 'after') => {
        for (const edit of edits) {
          const writeLayer = () => graph.updateNode(edit.id, structuredClone(edit[state]))
          if (edit.byLayout) graph.withLayoutMutations(writeLayer)
          else writeLayer()
        }
        ctx.requestRender()
      }
      // Publish the complete preview delta, including layout children and implicit edits, before
      // recording it, so the entry holds what else the edit changes.
      write('after')
      ctx.undo.push({ label, forward: () => write('after'), inverse: () => write('before') })
    }

    function cancel() {
      if (closed) return
      close()
      for (const [id, { before }] of touched) graph.updateNodePreview(id, structuredClone(before))
      // Cancelled or not, the canvas draws the final values anew; only a commit tells listeners of
      // an edit.
      if (touched.size > 0) ctx.requestRender()
    }

    const listeners = [
      ...INTERRUPTIONS.map((event) => ctx.onEditorEvent(event, cancel)),
      ctx.onEditorEvent('node:deleted', (id) => {
        if (targets.has(id) || touched.has(id)) cancel()
      })
    ]
    const preview: NodePreview = {
      get closed() {
        return closed
      },
      update,
      commit,
      cancel
    }
    open = preview
    return preview
  }

  return { beginNodePreview, cancelNodePreviews }
}
