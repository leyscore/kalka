import { baseKeymap } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import {
  AllSelection,
  EditorState,
  Selection,
  TextSelection,
  type Command
} from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'

import type { Editor, ExternalTextEditor } from '@kalka/core/editor'
import type {
  CharacterStyleOverride,
  SceneNode,
  TextHyperlink,
  TextListType
} from '@kalka/scene-graph'

import type { DomSceneProjector } from '#vue/canvas/dom-scene/projector'
import {
  editsNatively,
  outsideHTMLKeymap,
  typeKeyPress
} from '#vue/canvas/dom-scene/text/outside-html'
import {
  handleListShortcut,
  indentListItem,
  liftListItem,
  paragraphDecorations,
  setListType,
  splitListItem
} from '#vue/canvas/dom-scene/text/paragraphs'
import { docToText, textSchema, textToDoc } from '#vue/canvas/dom-scene/text/schema'
import {
  hasNoElement,
  isDrawnText,
  overDrawnText,
  standIn,
  type TextStandIn
} from '#vue/canvas/dom-scene/text/stand-in'

type StyleKey = keyof CharacterStyleOverride

/** Keys held before the editor has focus that its keymap runs; any other is a character. */
const EDITING_KEYS = new Set(['Enter', 'Backspace'])

/** Specific enough to outrank a site's `*:focus-visible` or `:focus` ring, important or not. */
const EDITED_TEXT_CSS = [
  '.ProseMirror.ProseMirror-focused:focus, .ProseMirror.ProseMirror-focused:focus-visible { outline: none !important; }',
  // The element of a page drawn from its code collapses spaces, which would hide those typed.
  ':where(.ProseMirror) { white-space: pre-wrap; }'
].join('\n')

/** What held keys type into an empty text: characters, line breaks and deletions. */
function typedText(keys: readonly string[]): string {
  let text = ''
  for (const key of keys) {
    if (key === 'Backspace') text = text.slice(0, -1)
    else text += key === 'Enter' ? '\n' : key
  }
  return text
}

/** Whether a key event was meant for a field of the app, such as a panel input. */
function targetsField(event: KeyboardEvent): boolean {
  const target = event.target
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.localName === 'input' || target.localName === 'textarea'
}

/** The style the characters in a range share for `key`, the layer's own where no run sets it. */
function effective(
  doc: ProseMirrorNode,
  from: number,
  to: number,
  node: SceneNode,
  key: StyleKey
): unknown[] {
  const values: unknown[] = []
  doc.nodesBetween(from, to, (child) => {
    if (!child.isText) return
    const style = child.marks[0]?.attrs.style as CharacterStyleOverride | undefined
    values.push(style?.[key] ?? node[key as keyof SceneNode])
  })
  return values
}

/**
 * Sets or clears one style field on the selection, keeping the rest of each run's style. With
 * no selection, it applies to what is typed next.
 */
function setStyle(key: StyleKey, value: unknown): Command {
  return (state, dispatch) => {
    const { from, to, empty } = state.selection
    const type = textSchema.marks.style
    const restyle = (style: CharacterStyleOverride): CharacterStyleOverride => {
      const entries = Object.entries(style).filter(([name]) => name !== key)
      if (value !== undefined) entries.push([key, value])
      return Object.fromEntries(entries)
    }
    if (!dispatch) return true
    const tr = state.tr
    if (empty) {
      const current = (state.storedMarks ?? state.selection.$from.marks()).find(
        (mark) => mark.type === type
      )
      const style = restyle((current?.attrs.style as CharacterStyleOverride | undefined) ?? {})
      tr.setStoredMarks(Object.keys(style).length > 0 ? [type.create({ style })] : [])
    } else {
      state.doc.nodesBetween(from, to, (child, pos) => {
        if (!child.isText) return
        const start = Math.max(from, pos)
        const end = Math.min(to, pos + child.nodeSize)
        const style = restyle(
          (child.marks[0]?.attrs.style as CharacterStyleOverride | undefined) ?? {}
        )
        tr.removeMark(start, end, type)
        if (Object.keys(style).length > 0) tr.addMark(start, end, type.create({ style }))
      })
    }
    dispatch(tr)
    return true
  }
}

/**
 * Text editing in the page: the layer's own element in its artboard becomes a ProseMirror
 * editor, so typing, selection, IME, spell checking and clipboard are the browser's. Each change
 * goes straight into the graph as `text` and `styleRuns`; the DOM layout engine measures the
 * element as it grows. In-edit undo is ProseMirror's; leaving the edit records one undo step.
 */
export class DomTextEditor implements ExternalTextEditor {
  private view: EditorView | null = null
  private nodeId: string | null = null
  private focusFrame = 0
  private openFrame = 0
  /** What is typed in when the text has no element of its own, as in a field. */
  private standIn: TextStandIn | null = null
  private stopWatchingParagraphs: (() => void) | null = null
  /** The artboard stylesheet that keeps the page's focus ring off the text being typed. */
  private editedTextSheet: HTMLStyleElement | null = null
  /**
   * Keys pressed between the start of the edit and the editor's focus, which reach the app's
   * window instead: a new layer's artboard may still be loading. Null once the editor has focus.
   */
  private early: string[] | null = null

  constructor(
    private readonly editor: Editor,
    private readonly projector: DomSceneProjector
  ) {}

  start(nodeId: string): void {
    this.stop()
    this.early = []
    window.addEventListener('keydown', this.holdEarlyKey, { capture: true })
    this.open(nodeId)
  }

  /**
   * As in Figma, typing right after the click lands in the new text: keys that reach the app
   * before the editor has focus are kept, so neither are they lost nor do they run shortcuts,
   * and replayed into the editor once it has focus. Escape ends the edit.
   */
  private readonly holdEarlyKey = (event: KeyboardEvent): void => {
    const early = this.early
    if (!early || event.isComposing || targetsField(event)) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const { key } = event
    // One character, as a key's value is unless it names the key, such as `ArrowLeft`.
    const character = key.length === 1 || (key.length === 2 && (key.codePointAt(0) ?? 0) > 0xffff)
    const held = EDITING_KEYS.has(key) || character
    if (!held && key !== 'Escape') return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (held) {
      early.push(key)
      return
    }
    const id = this.editor.state.editingTextId
    if (this.view) {
      this.replayEarlyKeys()
    } else if (id && typedText(early)) {
      // The editor has not opened yet: what was typed is the text, as the editor would have made it.
      this.editor.updateTextEditNode(id, { text: typedText(early), styleRuns: [] })
    }
    this.editor.commitTextEdit()
  }

  /** Types the keys held before the editor had focus, and stops holding keys. */
  private replayEarlyKeys(): void {
    const early = this.early
    this.stopHoldingKeys()
    const view = this.view
    if (!view || !early) return
    const native = editsNatively(view.dom)
    for (const key of early) {
      if (EDITING_KEYS.has(key)) {
        const dispatch = (tr: Parameters<EditorView['dispatch']>[0]) => this.dispatch(tr)
        if (!native && outsideHTMLKeymap[key]?.(view.state, dispatch, view)) continue
        baseKeymap[key]?.(view.state, dispatch, view)
      } else {
        this.dispatch(view.state.tr.insertText(key))
      }
    }
  }

  private stopHoldingKeys(): void {
    this.early = null
    window.removeEventListener('keydown', this.holdEarlyKey, { capture: true })
  }

  private open(nodeId: string): void {
    const node = this.editor.graph.getNode(nodeId)
    const element = node ? this.elementFor(node) : undefined
    if (!node || !element) {
      this.projector.unlock(nodeId)
      // A layer added just now, such as by a quick click of the text tool, has no element until
      // its artboard loads; the edit opens once it does, unless it has ended meanwhile.
      if (node && this.editor.state.editingTextId === nodeId)
        this.openFrame = requestAnimationFrame(() => this.open(nodeId))
      return
    }
    this.nodeId = nodeId
    const { kind } = this.standIn ?? {}
    const { isField } = this
    const isOneLine = kind === 'line' || kind === 'drawn'
    // A text on a path draws as SVG, where the browser types nothing itself.
    const native = editsNatively(element)
    const toggle =
      (key: StyleKey, on: unknown, off: unknown, isOn: (value: unknown) => boolean): Command =>
      (state, dispatch) => {
        const current = this.editor.graph.getNode(nodeId)
        if (!current) return false
        const { from, to } = state.selection
        const values = effective(state.doc, from, to, current, key)
        const allOn = values.length > 0 ? values.every(isOn) : isOn(current[key as keyof SceneNode])
        const value = allOn ? off : on
        // Back to the layer's own value: the run stops overriding it.
        return setStyle(key, value === current[key as keyof SceneNode] ? undefined : value)(
          state,
          dispatch
        )
      }
    const commit = () => {
      this.editor.commitTextEdit()
      return true
    }
    const state = EditorState.create({
      doc: textToDoc(node.text, node.styleRuns, node.listLines),
      plugins: [
        history(),
        keymap({ 'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo, Escape: commit }),
        // A field has one style for all its words, and what has one line ends with Enter.
        ...(isOneLine ? [keymap({ Enter: commit })] : []),
        ...(isField
          ? []
          : [
              keymap({
                'Mod-b': toggle('fontWeight', 700, 400, (weight) => Number(weight) >= 600),
                'Mod-i': toggle('italic', true, false, (italic) => italic === true),
                'Mod-u': toggle(
                  'textDecoration',
                  'UNDERLINE',
                  'NONE',
                  (decoration) => decoration === 'UNDERLINE'
                ),
                'Shift-Mod-x': toggle(
                  'textDecoration',
                  'STRIKETHROUGH',
                  'NONE',
                  (decoration) => decoration === 'STRIKETHROUGH'
                ),
                Enter: splitListItem,
                Backspace: liftListItem,
                Tab: indentListItem(1),
                'Shift-Tab': indentListItem(-1)
              })
            ]),
        ...(native ? [] : [keymap(outsideHTMLKeymap)]),
        keymap(baseKeymap)
      ]
    })
    this.view = new EditorView(
      // The artboard's own realm: `instanceof HTMLElement` from this one would be false.
      { mount: element as HTMLElement },
      {
        state,
        dispatchTransaction: (tr) => this.dispatch(tr),
        // Paragraph spacing, indent and list markers, drawn as the projection draws them.
        decorations: (current) => {
          const layer = this.editor.graph.getNode(nodeId)
          return layer ? paragraphDecorations(current.doc, layer) : null
        },
        handleTextInput: isField || isOneLine ? undefined : handleListShortcut,
        handleKeyPress: native ? undefined : typeKeyPress,
        // Pasted text keeps the style where it lands, as in Figma; formatting from elsewhere does not.
        handlePaste: (view, event) => {
          const text = event.clipboardData?.getData('text/plain')
          if (text === undefined) return false
          const typed = isOneLine ? text.replaceAll(/[\r\n]+/g, ' ') : text
          view.dispatch(view.state.tr.insertText(typed))
          return true
        }
      }
    )
    // The page's own stylesheet reaches the editable element: an imported site's focus ring
    // (`:focus-visible { outline: … }`) would frame the text while it is typed. The layer's inline
    // style belongs to the projection, which rewrites it, so the rule goes in a sheet of its own.
    const artboard = this.view.dom.ownerDocument
    this.editedTextSheet = artboard.createElement('style')
    this.editedTextSheet.textContent = EDITED_TEXT_CSS
    artboard.head.append(this.editedTextSheet)
    // Keys reach the artboard's own window; app shortcuts listen on the editor's.
    this.view.dom.addEventListener('keydown', this.forwardShortcut)
    // Spacing set in the panel while typing redraws the paragraphs.
    this.stopWatchingParagraphs = this.editor.onEditorEvent('node:updated', (id, changes) => {
      const spacing = ['paragraphSpacing', 'paragraphIndent', 'listSpacing'].some(
        (field) => field in changes
      )
      if (id !== nodeId || !spacing) return
      this.view?.updateState(this.view.state)
    })
    this.selectAll()
    this.focus()
  }

  /** The element to type a text in, once it is there: its own, or one in place of its words. */
  private elementFor(node: SceneNode): Element | undefined {
    const { graph } = this.editor
    const own = this.projector.lock(node.id)
    if (own && node.writtenElement !== null && isDrawnText(own)) {
      this.standIn = overDrawnText(own)
      return this.standIn?.element
    }
    if (own) return own
    const around = node.parentId ? this.projector.elementOf(node.parentId) : undefined
    if (!around || !hasNoElement(graph, node)) return undefined
    this.standIn = standIn(graph, node, around)
    return this.standIn?.element
  }

  /**
   * A shortcut the text editor leaves alone, such as save or open, goes on to the app as if it
   * were pressed there. Undo, formatting and plain typing stay the editor's.
   */
  private readonly forwardShortcut = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || !(event.metaKey || event.ctrlKey)) return
    const forwarded = new KeyboardEvent('keydown', {
      key: event.key,
      code: event.code,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      repeat: event.repeat,
      bubbles: true,
      cancelable: true
    })
    window.dispatchEvent(forwarded)
    // Handled by the app, it must not also do what the browser would, such as saving the page.
    if (forwarded.defaultPrevented) event.preventDefault()
  }

  stop(): void {
    this.stopHoldingKeys()
    cancelAnimationFrame(this.openFrame)
    cancelAnimationFrame(this.focusFrame)
    const id = this.nodeId
    const frame = this.view?.dom.ownerDocument.defaultView?.frameElement
    this.view?.dom.removeEventListener('keydown', this.forwardShortcut)
    this.editedTextSheet?.remove()
    this.editedTextSheet = null
    this.stopWatchingParagraphs?.()
    this.stopWatchingParagraphs = null
    this.view?.destroy()
    this.standIn?.remove()
    this.standIn = null
    // Focus leaves the artboard with the edit, so the app's shortcuts hear the next key.
    if (frame && document.activeElement === frame && frame instanceof HTMLElement) frame.blur()
    this.view = null
    this.nodeId = null
    if (id) this.projector.unlock(id)
  }

  /** Whether what is edited is what a field shows, which has one style and no lists. */
  private get isField(): boolean {
    return this.standIn?.kind === 'line' || this.standIn?.kind === 'area'
  }

  styleSelection(style: CharacterStyleOverride): boolean {
    const view = this.view
    if (!view || view.state.selection.empty || this.isField) return false
    for (const [key, value] of Object.entries(style)) {
      setStyle(key as StyleKey, value)(view.state, (tr) => this.dispatch(tr))
    }
    return true
  }

  selectLink(): TextHyperlink | null {
    const view = this.view
    if (!view) return null
    const { selection } = view.state
    const { empty } = selection
    // Select all starts outside the first paragraph, so look from the first character on.
    const $from = selection.$from.parent.isTextblock
      ? selection.$from
      : (Selection.findFrom(selection.$from, 1, true)?.$from ?? selection.$from)
    const linkOf = (child: ProseMirrorNode | undefined) =>
      (child?.marks[0]?.attrs.style as CharacterStyleOverride | undefined)?.hyperlink ?? null
    const pieces: { start: number; end: number; link: TextHyperlink | null }[] = []
    $from.parent.forEach((child, offset) => {
      pieces.push({ start: offset, end: offset + child.nodeSize, link: linkOf(child) })
    })
    const offset = $from.parentOffset
    // The caret takes the link of the characters after it, or before it at a link's end.
    const at = pieces.findIndex(
      (piece) => offset >= piece.start && offset < piece.end && piece.link !== null
    )
    const index =
      at !== -1 ? at : pieces.findIndex((piece) => piece.end === offset && piece.link !== null)
    const link = pieces[index]?.link ?? null
    if (!link || !empty) return link
    const same = (piece: (typeof pieces)[number] | undefined) =>
      piece?.link?.type === link.type && piece.link.value === link.value
    let first = index
    let last = index
    while (same(pieces[first - 1])) first--
    while (same(pieces[last + 1])) last++
    const base = $from.start()
    const from = base + (pieces[first]?.start ?? offset)
    const to = base + (pieces[last]?.end ?? offset)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)))
    return link
  }

  listSelection(type: TextListType): boolean {
    const view = this.view
    if (!view || this.isField) return false
    return setListType(type)(view.state, (tr) => this.dispatch(tr))
  }

  selectAll(): void {
    const view = this.view
    if (!view) return
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    this.focus()
  }

  setCursorAt(x: number, y: number, extend = false): void {
    const view = this.view
    const position = this.positionAt(x, y)
    if (!view || position === null) return
    const anchor = extend ? view.state.selection.anchor : position
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, position))
    )
    this.focus()
  }

  selectWordAt(x: number, y: number): void {
    const view = this.view
    const position = this.positionAt(x, y)
    if (!view || position === null) return
    const $pos = view.state.doc.resolve(position)
    const text = $pos.parent.textContent
    const offset = $pos.parentOffset
    const isWord = (char: string | undefined) =>
      char !== undefined && /[\p{L}\p{N}_'’-]/u.test(char)
    let start = offset
    let end = offset
    while (start > 0 && isWord(text[start - 1])) start--
    while (end < text.length && isWord(text[end])) end++
    const base = position - offset
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, base + start, base + end))
    )
    this.focus()
  }

  /** A point in the layer's own coordinates, as a document position. */
  private positionAt(x: number, y: number): number | null {
    const view = this.view
    if (!view) return null
    const box = view.dom.getBoundingClientRect()
    const clamp = (value: number, min: number, max: number) =>
      Math.min(Math.max(value, min + 1), max - 1)
    const hit = view.posAtCoords({
      left: clamp(box.left + x, box.left, box.right),
      top: clamp(box.top + y, box.top, box.bottom)
    })
    return hit?.pos ?? null
  }

  /** The page takes focus back after the pointer event that placed the caret, or a dialog. */
  focus(): void {
    cancelAnimationFrame(this.focusFrame)
    this.focusFrame = requestAnimationFrame(() => {
      this.view?.focus()
      if (this.early) this.replayEarlyKeys()
    })
  }

  private dispatch(tr: Parameters<EditorView['dispatch']>[0]): void {
    const view = this.view
    if (!view || !this.nodeId) return
    view.updateState(view.state.apply(tr))
    if (!tr.docChanged) return
    this.editor.updateTextEditNode(this.nodeId, docToText(view.state.doc))
  }
}
