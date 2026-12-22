import type { Paragraph } from 'canvaskit-wasm'

import type { SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas'

export interface TextEditorState {
  nodeId: string
  text: string
  cursor: number
  /** Where the selection began, or null while there is only a cursor. */
  selectionAnchor: number | null
  /** The text as Skia lays it out, or null while no renderer is attached. */
  paragraph: Paragraph | null
}

const WORD_SEPARATOR = /[\s.,;:!?()[\]{}"'`<>/\\|@#$%^&*~+=\-_]/

/**
 * The text edit of a host that brings no editor of its own, such as a headless one: the text,
 * its cursor and selection, and the paragraph that maps a point to a character.
 */
export class TextEditor {
  private edit: TextEditorState | null = null
  /** The layer the paragraph was built from, and the renderer's fonts at that time. */
  private laidOut: { node: SceneNode; fontGeneration: number } | null = null
  private renderer: SkiaRenderer | null = null

  get isActive(): boolean {
    return this.edit !== null
  }

  /** The edit in progress, its paragraph rebuilt when a font arrived since it was laid out. */
  get state(): TextEditorState | null {
    if (this.laidOut && this.renderer?.fontGeneration !== this.laidOut.fontGeneration) {
      this.layOut(this.laidOut.node)
    }
    return this.edit
  }

  setRenderer(renderer: SkiaRenderer | null): void {
    this.renderer = renderer
  }

  start(node: SceneNode): void {
    this.stop()
    this.edit = {
      nodeId: node.id,
      text: node.text,
      cursor: node.text.length,
      selectionAnchor: null,
      paragraph: null
    }
    this.layOut(node)
  }

  stop(): void {
    this.edit?.paragraph?.delete()
    this.edit = null
    this.laidOut = null
  }

  /** Types `text` over the selection, or at the cursor. */
  insert(text: string, node: SceneNode): void {
    const { edit } = this
    if (!edit) return
    const [start, end] = selectedRange(edit)
    this.replace(edit, start, end, text, node)
  }

  /** Deletes the selection, or the character before the cursor. */
  backspace(node: SceneNode): void {
    const { edit } = this
    if (!edit) return
    const [start, end] = selectedRange(edit)
    this.replace(edit, start === end ? Math.max(0, start - 1) : start, end, '', node)
  }

  selectAll(): void {
    if (this.edit) select(this.edit, 0, this.edit.text.length)
  }

  /** Puts the cursor at a point of the layer, or drags the selection there with `extend`. */
  setCursorAt(x: number, y: number, extend = false): void {
    const { edit } = this
    const position = this.characterAt(x, y)
    if (!edit || position === null) return
    select(edit, extend ? (edit.selectionAnchor ?? edit.cursor) : null, position)
  }

  selectWordAt(x: number, y: number): void {
    const { edit } = this
    const position = this.characterAt(x, y)
    if (!edit || position === null) return
    let start = position
    while (start > 0 && !WORD_SEPARATOR.test(edit.text[start - 1])) start--
    const length = edit.text.slice(position).search(WORD_SEPARATOR)
    select(edit, start, length < 0 ? edit.text.length : position + length)
  }

  private replace(
    edit: TextEditorState,
    start: number,
    end: number,
    text: string,
    node: SceneNode
  ): void {
    edit.text = `${edit.text.slice(0, start)}${text}${edit.text.slice(end)}`
    select(edit, null, start + text.length)
    this.layOut(node)
  }

  private layOut(node: SceneNode): void {
    const { edit, renderer } = this
    if (!edit || !renderer) return
    edit.paragraph?.delete()
    edit.paragraph = renderer.buildParagraph({ ...node, text: edit.text })
    this.laidOut = { node, fontGeneration: renderer.fontGeneration }
  }

  private characterAt(x: number, y: number): number | null {
    const paragraph = this.edit?.paragraph
    if (!paragraph) return null
    return paragraph.getGlyphPositionAtCoordinate(x, y - this.textTop(paragraph)).pos
  }

  /** How far the vertical alignment pushes the text down its box. */
  private textTop(paragraph: Paragraph): number {
    const node = this.laidOut?.node
    if (!node || node.textAlignVertical === 'TOP') return 0
    const room = Math.max(0, node.height - paragraph.getHeight())
    return node.textAlignVertical === 'BOTTOM' ? room : room / 2
  }
}

function select(edit: TextEditorState, anchor: number | null, cursor: number): void {
  edit.selectionAnchor = anchor
  edit.cursor = cursor
}

function selectedRange({ cursor, selectionAnchor }: TextEditorState): [start: number, end: number] {
  const anchor = selectionAnchor ?? cursor
  return [Math.min(anchor, cursor), Math.max(anchor, cursor)]
}
