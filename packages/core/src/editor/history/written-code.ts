import {
  editWritten,
  keepsWrittenHTML,
  PreviewedLayers,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'
import { styleEdits } from '@kalka/scene-graph/css-model'
import type { UndoEntry } from '@kalka/scene-graph/undo'

import type { EditorContext } from '#core/editor/types'

import { writeWords } from './written-words'

/**
 * Writes the edits of layers into the code of the page they were written as, which is what the
 * canvas draws. Undo puts the code back as it was, to the character, with the layers.
 */
export function createWrittenCodeJournal() {
  /** The code of each artboard from before the edit being made. */
  const before = new Map<string, WrittenHTML>()
  const previewed = new PreviewedLayers()
  let context: EditorContext | null = null

  function writtenArtboard(node: SceneNode): SceneNode | null {
    const graph = context?.graph
    let layer: SceneNode | undefined = node
    while (layer && !layer.written)
      layer = layer.parentId ? graph?.getNode(layer.parentId) : undefined
    return layer ?? null
  }

  /** Whether a change of layers is an edit, rather than undo or layout measuring what it gave. */
  function isEdit({ graph, undo }: EditorContext): boolean {
    return !undo.isReplaying && !graph.isApplyingLayout && !graph.isApplyingDerivedLayout
  }

  function onPreviewed(
    id: string,
    _changes: Partial<SceneNode>,
    previous: Partial<SceneNode>
  ): void {
    if (!context || !keepsWrittenHTML() || !isEdit(context)) return
    const node = context.graph.getNode(id)
    if (node && node.writtenElement !== null) previewed.changed(node, previous)
  }

  function onUpdated(id: string, changes: Partial<SceneNode>, previous: Partial<SceneNode>): void {
    if (!context || !keepsWrittenHTML() || 'written' in changes || 'writtenElement' in changes)
      return
    if (!isEdit(context)) return
    const { graph } = context
    const node = graph.getNode(id)
    if (!node || node.writtenElement === null) return
    const artboard = writtenArtboard(node)
    if (!artboard?.written) return
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    // A gesture that ends publishes fields its previews already set.
    const from = { ...node, ...previous, ...previewed.before(id) }
    previewed.forget(id)
    const element = node.writtenElement
    const styles = Object.entries(styleEdits(from, node, parent))
    const written = editWritten(artboard.written, (source) => {
      for (const [name, value] of styles) source.edit({ op: 'style', id: element, name, value })
      if (node.type === 'TEXT') writeWords(source, element, from, node)
    })
    if (written === artboard.written) return
    if (!before.has(artboard.id)) before.set(artboard.id, artboard.written)
    graph.updateNode(artboard.id, { written })
  }

  function onRecord(entry: UndoEntry): UndoEntry {
    if (before.size === 0 || !context) return entry
    const { graph } = context
    const codes = [...before].map(([id, code]) => ({
      id,
      code,
      edited: graph.getNode(id)?.written ?? null
    }))
    before.clear()
    const restore = (id: string, written: WrittenHTML | null) =>
      context?.graph.updateNode(id, { written })
    return {
      ...entry,
      forward: () => {
        entry.forward()
        for (const { id, edited } of codes) restore(id, edited)
      },
      inverse: () => {
        entry.inverse()
        for (const { id, code } of codes) restore(id, code)
      }
    }
  }

  function bind(ctx: EditorContext): void {
    context = ctx
    ctx.onEditorEvent('node:previewUpdated', onPreviewed)
    ctx.onEditorEvent('node:updated', onUpdated)
    // What changed outside a recorded edit belongs to no entry.
    ctx.onEditorEvent('history:changed', () => before.clear())
    ctx.onEditorEvent('graph:replaced', () => {
      before.clear()
      previewed.clear()
    })
  }

  return { onRecord, bind }
}
