import { pick } from 'es-toolkit'

import {
  keepsWrittenHTML,
  readingWritten,
  writtenArtboard,
  type CharacterStyleOverride,
  type SceneGraph,
  type SceneNode,
  type TextHyperlink,
  type TextListType,
  type UndoEntry
} from '@kalka/scene-graph'

import { wordsPlace } from '#core/editor/history/written/typed'
import { drawingAround } from '#core/editor/page-elements/drawings'
import { emptyFieldText } from '#core/editor/page-elements/fields'
import { weightToStyle } from '#core/text/fonts'
import { hasGlyphOutlines } from '#core/text/opentype'

import { textAutoResizeChanges } from './text/auto-resize'
import { pathTextEditChanges } from './text/path-edit'
import { recordTextEdit } from './text/record'
import {
  isSameText,
  pathLettering,
  sizeFromParagraph,
  startSession,
  typedText,
  type TextEditSession
} from './text/session'
import type { EditorContext } from './types'

interface TextActionOptions {
  /** Deletes layers as one undo step; an edit that leaves its text layer empty removes it. */
  deleteNodes?: (ids: Iterable<string>) => void
}

/** Tools that leave a text edit open: the one it hands over to, and the hand held with Space. */
const TOOLS_KEEPING_TEXT_EDIT = new Set(['SELECT', 'HAND'])

/**
 * Whether a text can be typed in. One on a path is drawn from the outlines of its glyphs: without
 * its font new ones cannot be made, and typing would spoil the lettering it came with.
 */
const canType = ({ textPathData, fontFamily, fontWeight, italic }: SceneNode) =>
  !textPathData ||
  hasGlyphOutlines({ family: fontFamily, style: weightToStyle(fontWeight, italic) })

/**
 * Whether a layer shows words that the code of its page doesn't say, such as the bullet of a list:
 * the page would go on drawing them as they are.
 */
const isDrawnByPage = (graph: SceneGraph, layer: SceneNode) =>
  keepsWrittenHTML() &&
  layer.text !== '' &&
  layer.writtenElement === null &&
  writtenArtboard(graph, layer) !== null &&
  wordsPlace(graph, layer) === null

/**
 * Typing in a text layer, in an editor of the page's own when one is installed and otherwise in
 * the canvas's. One edit, from its start to its end, is one undo step.
 */
export function createTextActions(ctx: EditorContext, { deleteNodes }: TextActionOptions = {}) {
  let session: TextEditSession | null = null
  /**
   * The step that made the layer being edited, when the edit starts on one without text: its first
   * text joins that step, so one Undo removes the new layer.
   */
  let creation: UndoEntry | undefined

  /** The page's editor, when `id` is what it edits. */
  const typingIn = (id: string) =>
    ctx.state.editingTextId === id ? ctx.getExternalTextEditor() : null

  function updateTextEditNode(id: string, changes: Partial<SceneNode>) {
    const layer = ctx.graph.getNode(id)
    if (layer) ctx.graph.updateNode(id, { ...changes, ...pathTextEditChanges(layer, changes) })
  }

  function startTextEditing(id: string) {
    if (ctx.state.editingTextId) commitTextEdit()
    const layer = ctx.graph.getNode(id)
    if (!layer || !canType(layer) || isDrawnByPage(ctx.graph, layer)) return
    session = startSession(layer)
    creation = layer.text === '' ? ctx.undo.peekUndo() : undefined
    ctx.state.editingTextId = id

    const external = ctx.getExternalTextEditor()
    const canvas = ctx.getTextEditor()
    if (external) external.start(id)
    else if (canvas) {
      canvas.setRenderer(ctx.getRenderer())
      canvas.start(layer)
    }
    ctx.requestRender()
  }

  /** Ends an edit in the page's editor, which wrote each change to the layer as it was typed. */
  function finishExternal({ typed, lettering }: TextEditSession, layer: SceneNode) {
    // A field with nothing typed in it shows its placeholder, which its layer then says.
    const placeholder = layer.text === '' ? emptyFieldText(ctx.graph, layer) : ''
    if (placeholder)
      readingWritten(ctx.graph, () => updateTextEditNode(layer.id, { text: placeholder }))
    const now = typedText(layer)
    if (isSameText(typed, now)) return false
    const words = ['text', 'styleRuns', 'listLines'] as const
    // The browser lays every text out but those of an SVG, whose size is worked out here.
    const isDrawn = drawingAround(ctx.graph, layer) !== null
    const fields = isDrawn ? ([...words, 'width', 'height'] as const) : words
    if (isDrawn) {
      const size = pick(textAutoResizeChanges(layer, pick(now, words)), ['width', 'height'])
      updateTextEditNode(layer.id, size)
    }
    recordTextEdit(ctx, layer, {
      before: { ...pick(typed, fields), ...lettering },
      after: { ...pick(typedText(layer), fields), ...(lettering && pathLettering(layer)) },
      written: () => ctx.runLayoutForNode(layer.id)
    })
    return true
  }

  /** Ends an edit in the canvas's editor, which has kept what was typed to itself. */
  function finishCanvas(
    { typed, lettering }: TextEditSession,
    layer: SceneNode,
    text: string,
    size: Partial<SceneNode>
  ) {
    if (isSameText(typed, { ...typedText(layer), text })) return false
    updateTextEditNode(layer.id, { text, styleRuns: typedText(layer).styleRuns, ...size })
    const fields = ['text', 'styleRuns', 'width', 'height'] as const
    recordTextEdit(ctx, layer, {
      before: { ...pick(typed, fields), ...lettering },
      after: { ...pick(typedText(layer), fields), ...(lettering && pathLettering(layer)) }
    })
    return true
  }

  /** Ends the edit in whichever editor has it; whether it changed the text. */
  function finishEdit(): boolean {
    const edit = session
    const layer = edit ? ctx.graph.getNode(edit.nodeId) : undefined
    const external = ctx.state.editingTextId ? ctx.getExternalTextEditor() : null
    const canvas = external ? null : ctx.getTextEditor()
    const typing = canvas?.state
    const text = typing?.text
    // Measured while the paragraph is there, which stopping deletes.
    const size =
      layer && typing && edit?.typed.text !== text ? sizeFromParagraph(layer, typing.paragraph) : {}
    external?.stop()
    canvas?.stop()
    session = null
    ctx.state.editingTextId = null

    if (!edit || !layer) return false
    if (external) return finishExternal(edit, layer)
    return text !== undefined && finishCanvas(edit, layer, text, size)
  }

  /**
   * As in Figma, a text layer left empty when its edit ends goes: one this edit made as if never
   * made, and one it emptied in the same undo step as the edit.
   */
  function removeEmpty(id: string, made: UndoEntry | undefined, edited: boolean) {
    const layer = ctx.graph.getNode(id)
    if (layer?.type !== 'TEXT' || layer.text !== '' || layer.textPathData) return
    if (made && ctx.undo.withdraw(made)) return
    const edit = ctx.undo.peekUndo()
    deleteNodes?.([id])
    if (edited && ctx.undo.peekUndo() !== edit) ctx.undo.mergeWithPrevious('Delete')
  }

  function commitTextEdit() {
    const id = ctx.state.editingTextId
    let made = creation
    const edited = finishEdit()
    if (edited) {
      if (made && ctx.undo.peekUndo(1) === made) ctx.undo.mergeWithPrevious(made.label)
      made = undefined
    }
    creation = undefined
    if (id) removeEmpty(id, made, edited)
    ctx.requestRender()
  }

  // Another tool ends the edit, as in Figma.
  ctx.onEditorEvent('tool:changed', (tool) => {
    if (ctx.state.editingTextId && !TOOLS_KEEPING_TEXT_EDIT.has(tool)) commitTextEdit()
  })

  return {
    startTextEditing,
    updateTextEditNode,
    commitTextEdit,
    /**
     * Styles the characters selected in the text being edited, rather than the layer; false when
     * `id` is not being edited or no characters are selected.
     */
    styleTextSelection: (id: string, style: CharacterStyleOverride): boolean =>
      typingIn(id)?.styleSelection?.(style) ?? false,
    /**
     * Sets the list of the paragraphs the selection touches in the text being edited, as Figma's
     * list buttons do while typing; false when `id` is not being edited.
     */
    listTextSelection: (id: string, type: TextListType): boolean =>
      typingIn(id)?.listSelection?.(type) ?? false,
    /**
     * The link the selection of the text being edited is in, the whole link selected when only
     * the caret is in it; null outside a link or when `id` is not being edited.
     */
    selectTextLink: (id: string): TextHyperlink | null => typingIn(id)?.selectLink?.() ?? null,
    /** Gives the text being edited the keyboard again, after a dialog took it. */
    focusTextEdit: () => {
      if (ctx.state.editingTextId) ctx.getExternalTextEditor()?.focus?.()
    }
  }
}
