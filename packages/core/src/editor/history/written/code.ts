import { isEqual } from 'es-toolkit'

import {
  editWritten,
  isReadingWritten,
  PreviewedLayers,
  writtenArtboard,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'
import { pageStyleEdits } from '@kalka/scene-graph/css-model'
import type { UndoEntry } from '@kalka/scene-graph/undo'

import type { EditorContext } from '#core/editor/types'

import { elementStyles } from './cells'
import { inlineStyleOf, roomAround, styleable } from './element'
import { writeStructure, type LayerBefore, type StructureChanges } from './structure'
import { eraseTyped, wordsPlace, writeTyped, type WordsPlace } from './typed'
import { writeWords } from './words'

/** The document whose edits a journal writes, and what tells undo from them. */
interface EditedDocument {
  graph: SceneGraph
  undo: { readonly isReplaying: boolean }
}

/**
 * Writes the edits of layers into the code of the page they were written as, which is what the
 * canvas draws. Undo puts the code back as it was, to the character, with the layers.
 */
export function createWrittenCodeJournal() {
  /** The code of each artboard from before the edit being made. */
  const before = new Map<string, WrittenHTML>()
  const previewed = new PreviewedLayers()
  /** What came, went and moved in each artboard and is not in its code yet. */
  const restructured = new Map<string, StructureChanges>()
  /** Each layer about to change as it is until then, which one deleted no longer tells. */
  const leaving = new Map<string, LayerBefore & { element: number; artboardId: string }>()
  /** Text layers about to change whose words another element holds, and what they said. */
  const typed = new Map<string, { place: WordsPlace; text: string }>()
  /** Artboards made just now with their code, which has their layers already. */
  const copied = new Set<string>()
  /** The elements layers had before the edit being made. */
  const elements = new Map<string, number | null>()
  let stopObserving: (() => void) | null = null
  let context: EditedDocument | null = null

  /** Whether a change of layers is an edit, rather than undo or layout measuring what it gave. */
  function isEdit({ graph, undo }: EditedDocument): boolean {
    return (
      !undo.isReplaying &&
      !graph.isApplyingLayout &&
      !graph.isApplyingDerivedLayout &&
      !isReadingWritten(graph)
    )
  }

  function onPreviewed(
    id: string,
    _changes: Partial<SceneNode>,
    previous: Partial<SceneNode>
  ): void {
    if (!context || !isEdit(context)) return
    const node = context.graph.getNode(id)
    if (node && (node.writtenElement !== null || typed.has(id))) previewed.changed(node, previous)
  }

  /** The layer as its code still has it: a gesture that ends publishes what its previews set. */
  function codedLayer(node: SceneNode, previous: Partial<SceneNode>): SceneNode {
    const from = { ...node, ...previous, ...previewed.before(node.id) }
    previewed.forget(node.id)
    return from
  }

  function onUpdated(id: string, changes: Partial<SceneNode>, previous: Partial<SceneNode>): void {
    if (!context || 'written' in changes || 'writtenElement' in changes) return
    if (!isEdit(context)) return
    const { graph } = context
    const node = graph.getNode(id)
    if (!node) return
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    const place = typed.get(id)?.place
    if (place) {
      const from = codedLayer(node, previous)
      typed.delete(id)
      const { written } = place.artboard
      if (written)
        setCode(
          place.artboard,
          editWritten(written, (source) =>
            writeTyped(
              source,
              place,
              from,
              node,
              parent,
              roomAround(graph, place.artboard, parent ?? node)
            )
          )
        )
      return
    }
    if (node.writtenElement === null) return
    const artboard = writtenArtboard(graph, node)
    // A layer that has just come in is written whole, as it then is.
    if (!artboard?.written || restructured.get(artboard.id)?.arrived.has(id)) return
    const from = codedLayer(node, previous)
    let element = node.writtenElement
    const written = editWritten(artboard.written, (source) => {
      const moved = from.x !== node.x || from.y !== node.y
      const inline = moved ? inlineStyleOf(source, element) : ''
      const edits = pageStyleEdits(from, node, parent, inline)
      const styles = Object.entries(elementStyles(source.element(element)?.name, edits, node))
      const dressed = styles.length > 0 || !isEqual(from.styleRuns, node.styleRuns)
      if (dressed) element = styleable(source, element)
      const room = roomAround(graph, artboard, node)
      for (const [name, value] of styles) {
        source.edit({ op: 'style', id: element, name, value })
        // A button painted anew still changes under the pointer.
        source.edit({ op: 'outrank', id: element, name, ...room })
      }
      if (styles.some(([name]) => name === 'width' || name === 'height'))
        source.edit({
          op: 'resize',
          id: element,
          layerWidth: node.width,
          layerHeight: node.height,
          ...room
        })
      if (node.type === 'TEXT') writeWords(source, element, from, node)
    })
    if (element !== node.writtenElement) setElement(id, element)
    setCode(artboard, written)
  }

  function setElement(id: string, element: number | null): void {
    const graph = context?.graph
    if (!elements.has(id)) elements.set(id, graph?.getNode(id)?.writtenElement ?? null)
    graph?.updateNode(id, { writtenElement: element })
  }

  function setCode(artboard: SceneNode, written: WrittenHTML): void {
    if (!artboard.written || written === artboard.written) return
    if (!before.has(artboard.id)) before.set(artboard.id, artboard.written)
    context?.graph.updateNode(artboard.id, { written })
  }

  function changesOf(artboardId: string): StructureChanges {
    let changes = restructured.get(artboardId)
    if (!changes) {
      changes = { gone: new Set(), arrived: new Set(), moved: new Map() }
      restructured.set(artboardId, changes)
      // Most edits record a step, which writes the changes; those of a script may not.
      queueMicrotask(writeRestructured)
    }
    return changes
  }

  function onWillChange(node: SceneNode): void {
    if (!context || !isEdit(context)) return
    if (node.type === 'TEXT' && !typed.has(node.id)) {
      const place = wordsPlace(context.graph, node)
      if (typed.size === 0) queueMicrotask(() => typed.clear())
      if (place) typed.set(node.id, { place, text: node.text })
    }
    if (node.writtenElement === null) return
    const artboard = writtenArtboard(context.graph, node)
    if (!artboard) return
    if (leaving.size === 0) queueMicrotask(() => leaving.clear())
    // A step that moves a layer also changes it: what counts is how it was before all of that.
    const { layer, parent } = leaving.get(node.id) ?? {
      layer: { ...node, ...previewed.before(node.id) },
      parent: node.parentId ? context.graph.getNode(node.parentId) : undefined
    }
    leaving.set(node.id, {
      element: node.writtenElement,
      artboardId: artboard.id,
      layer,
      parent
    })
  }

  function onCreated(node: SceneNode): void {
    if (!context || !isEdit(context)) return
    if (node.written) {
      copied.add(node.id)
      queueMicrotask(() => copied.clear())
      return
    }
    const artboard = writtenArtboard(context.graph, node)
    if (artboard && !copied.has(artboard.id)) changesOf(artboard.id).arrived.add(node.id)
  }

  function onDeleted(id: string): void {
    if (!context || !isEdit(context)) return
    const words = typed.get(id)
    typed.delete(id)
    if (words) {
      const artboard = context.graph.getNode(words.place.artboard.id)
      if (artboard?.written)
        setCode(
          artboard,
          editWritten(artboard.written, (source) => eraseTyped(source, words.place, words.text))
        )
      return
    }
    const left = leaving.get(id)
    if (left && context.graph.getNode(left.artboardId))
      changesOf(left.artboardId).gone.add(left.element)
  }

  function noteMoved(artboardId: string, layer: SceneNode, parent: SceneNode | undefined): void {
    const { moved } = changesOf(artboardId)
    if (!moved.has(layer.id)) moved.set(layer.id, leaving.get(layer.id) ?? { layer, parent })
  }

  /** An artboard put in a page with code is part of that code, and has none of its own. */
  function joinPage(artboard: SceneNode): void {
    const graph = context?.graph
    if (!graph || !artboard.written) return
    if (!before.has(artboard.id)) before.set(artboard.id, artboard.written)
    graph.updateNode(artboard.id, { written: null })
    for (const { node } of [{ node: artboard }, ...graph.flattenTree(artboard.id)])
      if (node.writtenElement !== null) setElement(node.id, null)
  }

  function onMoved(id: string, from: string | null): void {
    if (!context || !isEdit(context)) return
    const { graph } = context
    const node = graph.getNode(id)
    const parent = node?.parentId ? graph.getNode(node.parentId) : undefined
    if (!node || !parent) return
    if (node.written) {
      if (!writtenArtboard(graph, parent)) return
      joinPage(node)
    }
    const oldParent = from ? graph.getNode(from) : undefined
    const previous = oldParent && writtenArtboard(graph, oldParent)
    const artboardId = writtenArtboard(graph, parent)?.id
    if (artboardId !== undefined && previous?.id === artboardId) {
      noteMoved(artboardId, node, oldParent)
      return
    }
    if (previous && node.writtenElement !== null)
      changesOf(previous.id).gone.add(node.writtenElement)
    if (artboardId === undefined || copied.has(artboardId)) return
    const { arrived } = changesOf(artboardId)
    arrived.add(id)
    for (const entry of graph.flattenTree(id)) arrived.add(entry.node.id)
  }

  /** Writes what came, went and moved into the code of its artboards. */
  function writeRestructured(): void {
    if (!context || restructured.size === 0) return
    const { graph } = context
    const pending = [...restructured]
    restructured.clear()
    leaving.clear()
    for (const [id, changes] of pending) {
      const artboard = graph.getNode(id)
      if (!artboard?.written) continue
      let given: ReadonlyMap<string, number | null> = new Map()
      const written = editWritten(artboard.written, (source) => {
        given = writeStructure(graph, source, artboard, changes)
      })
      for (const [layerId, element] of given) setElement(layerId, element)
      setCode(artboard, written)
    }
  }

  function forgetEdit(): void {
    before.clear()
    elements.clear()
    leaving.clear()
    typed.clear()
  }

  function observe(): void {
    stopObserving?.()
    stopObserving =
      context?.graph.observeNodeChanges({
        before: onWillChange,
        created: onCreated,
        loaded: () => undefined
      }) ?? null
  }

  function onRecord(entry: UndoEntry): UndoEntry {
    writeRestructured()
    if (before.size === 0 || !context) return entry
    const { graph } = context
    const codes = [...before].map(([id, code]) => ({
      id,
      code,
      edited: graph.getNode(id)?.written ?? null
    }))
    const layers = [...elements].map(([id, element]) => ({
      id,
      element,
      edited: graph.getNode(id)?.writtenElement ?? null
    }))
    forgetEdit()
    const restore = (side: 'code' | 'edited') => {
      for (const layer of layers)
        context?.graph.updateNode(layer.id, {
          writtenElement: side === 'code' ? layer.element : layer.edited
        })
      for (const code of codes) context?.graph.updateNode(code.id, { written: code[side] })
    }
    return {
      ...entry,
      forward: () => {
        entry.forward()
        restore('edited')
      },
      inverse: () => {
        entry.inverse()
        restore('code')
      }
    }
  }

  function bind(ctx: EditorContext): void {
    context = ctx
    observe()
    ctx.onEditorEvent('node:previewUpdated', onPreviewed)
    ctx.onEditorEvent('node:updated', onUpdated)
    ctx.onEditorEvent('node:deleted', onDeleted)
    ctx.onEditorEvent('node:reparented', onMoved)
    ctx.onEditorEvent('node:reordered', (id, _parentId, _index, from) => onMoved(id, from))
    // What changed outside a recorded edit belongs to no entry.
    ctx.onEditorEvent('history:changed', forgetEdit)
    ctx.onEditorEvent('graph:replaced', () => {
      forgetEdit()
      restructured.clear()
      previewed.clear()
      observe()
    })
  }

  /** The same without an editor, for a document that has no undo steps. */
  function follow(graph: SceneGraph): void {
    context = { graph, undo: { isReplaying: false } }
    observe()
    graph.onNodeEvents({
      previewUpdated: onPreviewed,
      updated: onUpdated,
      deleted: onDeleted,
      reparented: onMoved,
      reordered: (id, _parentId, _index, from) => onMoved(id, from)
    })
  }

  return { onRecord, bind, follow }
}

/**
 * Has the edits a script or a tool makes to a document outside the app go into the code of its
 * pages, as an editor's do. They are there once the current task has run its microtasks.
 */
export function keepCodeInStep(graph: SceneGraph): void {
  createWrittenCodeJournal().follow(graph)
}
