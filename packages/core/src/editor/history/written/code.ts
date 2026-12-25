import { isEqual, pick } from 'es-toolkit'

import {
  continueWritten,
  editWritten,
  isReadingWritten,
  PreviewedLayers,
  readingWritten,
  writtenArtboard,
  writtenSource,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'
import { pageStyleEdits } from '@kalka/scene-graph/css-model'
import type { UndoEntry } from '@kalka/scene-graph/undo'

import { drawingAround, drawingHolding } from '#core/editor/page-elements/drawings'
import type { EditorContext } from '#core/editor/types'

import { elementStyles } from './cells'
import { closedByMove, disclosureChange, writeOpen } from './closed'
import {
  drawingBefore,
  isAsWritten,
  writeDrawing,
  type AddedLayers,
  type DrawingBefore
} from './drawing'
import { followCopies } from './drawing/copies'
import { fitDrawing } from './drawing/fit'
import { heldPlace } from './drawing/text'
import { inlineStyleOf, roomAround, styleable } from './element'
import { paintedEdits, writeDescription, writePicture } from './pictures'
import { writeStructure, type LayerBefore, type StructureChanges } from './structure'
import { eraseTyped, wordsPlace, writeTyped, type WordsPlace } from './typed'
import { isHiddenElement, showElement } from './visibility'
import { writeWords } from './words'

/** The document whose edits a journal writes, and what tells undo from them. */
interface EditedDocument {
  graph: SceneGraph
  undo: { readonly isReplaying: boolean }
}

const PLACED = ['x', 'y', 'width', 'height'] as const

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
  /** SVGs with edits not in their code yet, by the id of their layer, as they were until then. */
  const drawings = new Map<string, DrawingBefore>()
  /** Layers of SVGs that followed the edit being made, as they were before it. */
  const followers = new Map<string, Partial<SceneNode>>()
  /** Artboards made just now with their code, which has their layers already. */
  const copied = new Set<string>()
  /** The elements layers had before the edit being made. */
  const elements = new Map<string, number | null>()
  /** Whether the edit being made brought layers in, took some out or moved some elsewhere. */
  let isRestructuring = false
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

  /** Notes the SVG a layer is drawn in as it is until this edit, which is written once it ends. */
  function noteDrawing(root: SceneNode, id?: string, previous?: Partial<SceneNode>): void {
    if (!context || drawings.has(root.id)) return
    const { graph } = context
    const written = writtenArtboard(graph, root)?.written
    if (!written) return
    if (drawings.size === 0) queueMicrotask(writeEdits)
    drawings.set(
      root.id,
      drawingBefore(graph, root, written, (node) => ({
        ...node,
        ...(node.id === id && previous),
        ...previewed.before(node.id)
      }))
    )
  }

  /** Notes the SVG a layer holds others in, if one does, and returns it. */
  function noteDrawingIn(parent: SceneNode): SceneNode | null {
    const drawing = context && drawingHolding(context.graph, parent.id)
    if (drawing) noteDrawing(drawing)
    return drawing
  }

  /** The layer as its code still has it: a gesture that ends publishes what its previews set. */
  function codedLayer(node: SceneNode, previous: Partial<SceneNode>): SceneNode {
    const from = { ...node, ...previous, ...previewed.before(node.id) }
    previewed.forget(node.id)
    return from
  }

  /** Notes layers that an edit of others moves, as they were, for its undo to put them back. */
  function noteFollowers(layers: Iterable<readonly [string, Partial<SceneNode>]>): void {
    for (const [id, was] of layers) followers.set(id, { ...was, ...followers.get(id) })
  }

  /**
   * Keeps what an SVG draws where the browser does when an edit, or the layout of its page,
   * changes something else: its shapes follow its size, and a text stays on the point it is
   * placed by. A step that is undone puts back both, unless layout then measures them anew.
   */
  function followDrawing(node: SceneNode, previous: Partial<SceneNode>): void {
    if (!context || node.writtenElement === null || isReadingWritten(context.graph)) return
    const { graph, undo } = context
    if (graph.isApplyingDerivedLayout || (undo.isReplaying && !graph.isApplyingLayout)) return
    const was = { ...node, ...previous, ...previewed.before(node.id) }
    if (node.type === 'TEXT') {
      if (!('x' in previous || 'y' in previous) && drawingAround(graph, node))
        holdText(graph, was, node)
      return
    }
    const isSized = 'width' in previous || 'height' in previous
    if (!isSized || node.type !== 'FRAME' || node.childIds.length === 0) return
    if (drawingHolding(graph, node.id) !== node) return
    const known = drawings.get(node.id)?.layers
    const isPlaced = (layer: SceneNode) => {
      const coded = known?.get(layer.id)
      return coded !== undefined && PLACED.some((field) => coded[field] !== layer[field])
    }
    const layers = fitDrawing(graph, node, was, isPlaced)
    if (isEdit(context)) noteFollowers([[node.id, pick(was, PLACED)], ...layers])
  }

  /** Keeps a text of an SVG on the point it is placed by. */
  function holdText(graph: SceneGraph, was: SceneNode, node: SceneNode): void {
    if (context && isEdit(context)) noteFollowers([[node.id, pick(was, PLACED)]])
    const place = heldPlace(was, node)
    if (place.x !== node.x || place.y !== node.y)
      graph.applyDerivedLayoutDuring(() => graph.updateNode(node.id, place))
  }

  /** Shows or hides layers as their code does by itself. */
  function setVisible(layers: readonly SceneNode[], visible: boolean): void {
    const graph = context?.graph
    if (!graph) return
    noteFollowers(layers.map((layer) => [layer.id, { visible: layer.visible }] as const))
    readingWritten(graph, () => {
      for (const { id } of layers) graph.updateNode(id, { visible })
    })
  }

  /** Writes what showing or hiding a layer opens or closes; false when it does neither. */
  function writeDisclosure(node: SceneNode, changes: Partial<SceneNode>): boolean {
    const change = context && 'visible' in changes && disclosureChange(context.graph, node)
    if (!change) return false
    const { artboard, element } = change.disclosure
    if (artboard.written)
      setCode(
        artboard,
        editWritten(artboard.written, (source) => writeOpen(source, element, change.isOpen))
      )
    setVisible(change.others, change.isOpen)
    return true
  }

  function onUpdated(id: string, changes: Partial<SceneNode>, previous: Partial<SceneNode>): void {
    if (!context || 'written' in changes || 'writtenElement' in changes) return
    const { graph } = context
    const node = graph.getNode(id)
    if (node) followDrawing(node, previous)
    if (!node || !isEdit(context)) return
    const drawing = drawingAround(graph, node)
    if (drawing) {
      noteDrawing(drawing, id, previous)
      previewed.forget(id)
      return
    }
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
    const isDisclosed = writeDisclosure(node, changes)
    if (node.writtenElement === null) return
    const artboard = writtenArtboard(graph, node)
    // A layer that has just come in is written whole, as it then is.
    if (!artboard?.written || restructured.get(artboard.id)?.arrived.has(id)) return
    const from = codedLayer(node, previous)
    if (isDisclosed) from.visible = node.visible
    let element = node.writtenElement
    const written = continueWritten(artboard.written, (source) => {
      const moved = from.x !== node.x || from.y !== node.y
      const inline = moved ? inlineStyleOf(source, element) : ''
      const tag = source.element(element)?.name
      const edit = { from, to: node, parent }
      const edits = paintedEdits(graph, tag, edit, pageStyleEdits(from, node, parent, inline))
      writePicture(source, element, graph, edit)
      writeDescription(source, element, edit)
      const styles = Object.entries(elementStyles(tag, edits, node))
      const dressed = styles.length > 0 || !isEqual(from.styleRuns, node.styleRuns)
      if (dressed) element = styleable(source, element)
      const room = roomAround(graph, artboard, node)
      const isHidden = isHiddenElement(source, element)
      if (isHidden) showElement(source, element, true)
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
      const hides = from.visible === node.visible ? isHidden : !node.visible
      if (hides && id !== artboard.id) element = showElement(source, element, false)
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
    isRestructuring = true
    let changes = restructured.get(artboardId)
    if (!changes) {
      changes = { gone: new Set(), arrived: new Set(), moved: new Map() }
      restructured.set(artboardId, changes)
      // Most edits record a step, which writes the changes; those of a script may not.
      queueMicrotask(writeEdits)
    }
    return changes
  }

  function onWillChange(node: SceneNode): void {
    if (!context || !isEdit(context)) return
    const drawing = drawingAround(context.graph, node)
    if (drawing) noteDrawing(drawing)
    if (node.type === 'TEXT' && !drawing && !typed.has(node.id)) {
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
    const drawing = drawingAround(context.graph, node)
    if (drawing) noteDrawing(drawing)
    if (artboard && !copied.has(artboard.id)) changesOf(artboard.id).arrived.add(node.id)
  }

  function onDeleted(id: string): void {
    if (!context || !isEdit(context)) return
    const words = typed.get(id)
    typed.delete(id)
    if (words) {
      isRestructuring = true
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
    isRestructuring = true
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
    const [previousId, artboardId] = [oldParent, parent].map(
      (layer) => layer && writtenArtboard(graph, layer)?.id
    )
    // What an SVG draws is written in another way than a page, so it leaves one to go in the other.
    const inSame = noteDrawingIn(parent)?.id === drawingHolding(graph, from)?.id
    if (artboardId !== undefined && previousId === artboardId && inSame) {
      noteMoved(artboardId, node, oldParent)
      return
    }
    if (previousId !== undefined && node.writtenElement !== null)
      changesOf(previousId).gone.add(node.writtenElement)
    if (artboardId !== undefined) noteArrived(graph, artboardId, id)
  }

  function noteArrived(graph: SceneGraph, artboardId: string, id: string): void {
    if (copied.has(artboardId)) return
    const { arrived } = changesOf(artboardId)
    arrived.add(id)
    for (const { node } of graph.flattenTree(id)) arrived.add(node.id)
  }

  /** Writes what is not in the code of its artboards yet: what came, went and moved, and SVGs. */
  function writeEdits(): void {
    const added = writeRestructured()
    if (!context || drawings.size === 0) return
    const { graph } = context
    const pending = [...drawings]
    drawings.clear()
    for (const [id, drawn] of pending) {
      const root = graph.getNode(id)
      const artboard = root && writtenArtboard(graph, root)
      const svg = root?.writtenElement ?? null
      if (!root || !artboard?.written || svg === null) continue
      if (isAsWritten(graph, root, drawn, added)) continue
      const written = continueWritten(artboard.written, (source) =>
        writeDrawing(graph, root, drawn, added, { source, svg })
      )
      setCode(artboard, written)
      const source = writtenSource(written)
      if (!source) continue
      readingWritten(graph, () =>
        followCopies(artboard.id, root, {
          graph,
          before: drawn,
          tagOf: (element) => source.element(element)?.name,
          note: (layer, was) => noteFollowers([[layer.id, was]])
        })
      )
    }
  }

  /** Writes what came, went and moved, and returns the layers that came. */
  function writeRestructured(): AddedLayers {
    const added = new Map<string, string | null>()
    if (!context || restructured.size === 0) return added
    const { graph } = context
    const pending = [...restructured]
    restructured.clear()
    leaving.clear()
    for (const [id, changes] of pending) {
      const artboard = graph.getNode(id)
      if (!artboard?.written) continue
      for (const layer of closedByMove(graph, artboard, changes)) {
        setVisible([layer], !layer.visible)
        const was = changes.moved.get(layer.id)
        const shown = graph.getNode(layer.id)
        if (was && shown)
          changes.moved.set(layer.id, { ...was, layer: { ...was.layer, visible: shown.visible } })
      }
      let given: ReadonlyMap<string, number | null> = new Map()
      const written = continueWritten(artboard.written, (source) => {
        given = writeStructure(graph, source, artboard, changes, added)
      })
      for (const [layerId, element] of given) setElement(layerId, element)
      setCode(artboard, written)
    }
    return added
  }

  function forgetEdit(): void {
    before.clear()
    elements.clear()
    leaving.clear()
    typed.clear()
    followers.clear()
    isRestructuring = false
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
    writeEdits()
    if ((before.size === 0 && followers.size === 0) || !context) return entry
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
    const followed = [...followers].flatMap(([id, was]) => {
      const node = graph.getNode(id)
      const after = node && pick(node, Object.keys(was) as (keyof SceneNode)[])
      return after ? [{ id, was, after }] : []
    })
    const keepsLayers = !isRestructuring
    forgetEdit()
    const restoreCode = (side: 'code' | 'edited') => {
      for (const layer of layers)
        context?.graph.updateNode(layer.id, {
          writtenElement: side === 'code' ? layer.element : layer.edited
        })
      for (const code of codes) context?.graph.updateNode(code.id, { written: code[side] })
    }
    const replay = (step: () => void, side: 'code' | 'edited') => {
      // A step lays the page out, which has to be the page as it will be: the other one would
      // give its layers its own sizes. One that brings layers back needs them before their code.
      if (keepsLayers) restoreCode(side)
      step()
      for (const { id, was, after } of followed)
        context?.graph.updateNode(id, side === 'code' ? was : after)
      restoreCode(side)
    }
    return {
      ...entry,
      forward: () => replay(entry.forward, 'edited'),
      inverse: () => replay(entry.inverse, 'code')
    }
  }

  /** Follows the layers of a graph that has no editor, until the function it returns is called. */
  function follow(graph: SceneGraph): () => void {
    context = { graph, undo: { isReplaying: false } }
    observe()
    const { emitter } = graph
    const stops = [
      emitter.on('node:previewUpdated', onPreviewed),
      emitter.on('node:updated', onUpdated),
      emitter.on('node:deleted', onDeleted),
      emitter.on('node:reparented', onMoved),
      emitter.on('node:reordered', (id, _parentId, _index, from) => onMoved(id, from))
    ]
    return () => {
      for (const stop of stops) stop()
      stopObserving?.()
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
      drawings.clear()
      previewed.clear()
      observe()
    })
  }

  return { onRecord, bind, follow, flush: writeRestructured }
}

/**
 * Has the edits a script or a tool makes to a document outside the app go into the code of its
 * pages, as an editor's do. They are there once the current task has run its microtasks.
 */
export function keepCodeInStep(graph: SceneGraph): void {
  createWrittenCodeJournal().follow(graph)
}
