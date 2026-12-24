import { getNodeEditCapability, type Editor } from '@kalka/core/editor'
import { drawnLayers, readIcon, type SceneNode } from '@kalka/scene-graph'
import { getAbsolutePosition } from '@kalka/scene-graph/coordinate'

import type { CanvasLabelKind } from '#vue/canvas/labels/edit'
import type { HitTestFns } from '#vue/shared/input/select'
import type { DragState } from '#vue/shared/input/types'
import { nodeEditMethods } from '#vue/shared/input/vector/state'

interface TextEditInputOptions {
  editor: Editor
  hitFns: HitTestFns
  setDrag: (drag: DragState) => void
  renameLabel: (kind: CanvasLabelKind, node: SceneNode) => void
  /** Which click of a double or triple click this is, from 1. */
  clickCount: () => number
  /** Whether a layer was selected before the first of the clicks that follow each other. */
  wasSelectedBefore: (id: string) => boolean
}

/** The caret and layer of the text being edited, with a page point in the layer's own box. */
function editedText({ graph, state, textCaret }: Editor, cx: number, cy: number) {
  const node = state.editingTextId ? graph.getNode(state.editingTextId) : undefined
  if (!textCaret || !node) return null
  const { x, y } = getAbsolutePosition(node, drawnLayers(graph))
  return { caret: textCaret, node, x: cx - x, y: cy - y }
}

/** Selects text from where the drag began to the pointer. */
export function selectTextTo(editor: Editor, cx: number, cy: number) {
  const text = editedText(editor, cx, cy)
  if (!text) return
  text.caret.setCursorAt(text.x, text.y, true)
  editor.requestRender()
}

/** Edits a text with the word under the pointer selected, as a double-click does. */
function editTextAt(text: SceneNode, cx: number, cy: number, editor: Editor) {
  editor.select([text.id])
  editor.startTextEditing(text.id)
  // `startTextEditing` may decline, for instance when a path text's font is missing.
  if (editor.state.editingTextId !== text.id) return
  const edited = editedText(editor, cx, cy)
  if (!edited) return
  edited.caret.selectWordAt(edited.x, edited.y)
  editor.requestRender()
}

/** What clicks do to text and to what holds it: the caret, and what a double-click opens. */
export function createTextEditInput(options: TextEditInputOptions) {
  const { editor, hitFns, clickCount, wasSelectedBefore } = options

  /** Puts the caret in the edited text; a press outside it ends the edit, and may open another. */
  function pressEditedText(cx: number, cy: number, shiftKey: boolean): boolean {
    const text = editedText(editor, cx, cy)
    if (!text) {
      editor.commitTextEdit()
      return false
    }
    const { caret, node, x, y } = text
    if (x < 0 || y < 0 || x > node.width || y > node.height) {
      editor.commitTextEdit()
      const hit = hitFns.hitTestInScope(cx, cy, true)
      if (hit?.type !== 'TEXT' || hit.id === node.id) return false
      editTextAt(hit, cx, cy, editor)
      return true
    }
    const clicks = clickCount()
    if (clicks >= 3) caret.selectAll()
    else if (clicks === 2) caret.selectWordAt(x, y)
    else {
      caret.setCursorAt(x, y, shiftKey)
      options.setDrag({ type: 'text-select' })
    }
    editor.requestRender()
    return true
  }

  /**
   * Starts renaming the section, component or frame whose name is under the point. False when no
   * name is there, or the layer cannot be renamed.
   */
  function openLabel(cx: number, cy: number): boolean {
    const labels: Array<[CanvasLabelKind, SceneNode | null]> = [
      ['section-title', hitFns.hitTestSectionTitle(cx, cy)],
      ['component-label', hitFns.hitTestComponentLabel(cx, cy)],
      ['frame-title', hitFns.hitTestFrameTitle(cx, cy)]
    ]
    const [kind, layer] = labels.find(([, named]) => named) ?? []
    if (!kind || !layer) return false
    editor.select([layer.id])
    const { editable } = getNodeEditCapability(editor.graph, layer.id)
    if (editable && !layer.locked) options.renameLabel(kind, layer)
    return true
  }

  /**
   * The icon a deep hit lies in, short of the layer already selected: as in Figma, a double-click
   * stops at an icon, and only the next one goes into its paths.
   */
  function stopAtIcon(hit: SceneNode, selectedId: string | undefined): SceneNode {
    let stop = hit
    let node: SceneNode | undefined = hit
    while (node && node.id !== selectedId) {
      if (readIcon(node)) stop = node
      node = editor.graph.getNode(node.parentId ?? '')
    }
    return stop
  }

  /** Puts a word in an empty form field or table cell and selects it, to type over. */
  async function fillEmpty(id: string) {
    const text = await editor.fillEmptyPageElement(id)
    if (!text || !editor.state.selectedIds.has(id)) return
    editor.select([text.id])
    editor.startTextEditing(text.id)
    if (editor.state.editingTextId !== text.id) return
    editor.textCaret?.selectAll()
    editor.requestRender()
  }

  /** Goes one level into the selected container, as a double-click does in Figma. */
  function openContainer({ id }: SceneNode, cx: number, cy: number) {
    const { graph } = editor
    const inside =
      graph.hitTestSelectable({ x: cx, y: cy }, new Set(), { scopeId: id }) ??
      (graph.isPointInNode(id, { x: cx, y: cy }) ? graph.getNode(id) : null)
    const hit = inside && stopAtIcon(inside, id)
    editor.enterContainer(id)
    if (hit?.type === 'TEXT') editTextAt(hit, cx, cy, editor)
    else if (hit) editor.select([hit.id])
    else editor.clearSelection()
  }

  /** Opens the layer a double-click landed on: a text or a path to edit, or a layer to select. */
  function openLayer(hit: SceneNode, selectedId: string | undefined, cx: number, cy: number) {
    if (hit.type === 'VECTOR') {
      nodeEditMethods(editor).enterNodeEditMode?.(hit.id)
      return
    }
    const opensText =
      hit.type === 'TEXT' &&
      (hit.parentId === editor.state.currentPageId ||
        hit.id === selectedId ||
        wasSelectedBefore(hit.id))
    if (opensText) editTextAt(hit, cx, cy, editor)
    else editor.select([hit.id])
  }

  function openAt(cx: number, cy: number) {
    const { graph, state } = editor
    if (state.editingTextId || openLabel(cx, cy)) return
    const [first, other] = state.selectedIds
    const selected = first && !other ? graph.getNode(first) : undefined
    // The first click of this double-click selected an icon: it stays the icon, as in Figma.
    if (selected && readIcon(selected) && !wasSelectedBefore(selected.id)) return
    if (selected && editor.isEmptyPageElement(selected.id)) {
      void fillEmpty(selected.id)
      return
    }
    if (selected && !selected.locked && graph.isContainer(selected.id)) {
      openContainer(selected, cx, cy)
      return
    }
    const hit = hitFns.hitTestInScope(cx, cy, true)
    if (hit) openLayer(stopAtIcon(hit, selected?.id), selected?.id, cx, cy)
  }

  return { pressEditedText, openAt }
}
