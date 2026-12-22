import {
  EditorSelection,
  type EditorState,
  type StateEffect,
  type TransactionSpec
} from '@codemirror/state'

import type { DesignJSXElement } from '@kalka/design-jsx'

import { linkWritten, type LinkedElement } from './links'
import { blocksMoved, followMove, type MovedBlock } from './moves'
import { markStale, type StaleCode } from './stale'
import type { SyntaxNode, TextRange } from './syntax'

/** A linked element whose layer the canvas changed, and what the change is. */
export interface ElementChange {
  element: LinkedElement
  node: SyntaxNode
  /** Its opening tag, or all of it when it closes itself. */
  tag: SyntaxNode
  /** The layer when the code last matched it. */
  base: DesignJSXElement
  /** The layer now. */
  next: DesignJSXElement
}

/** Layers of the elements in a stretch of written text, which starts at `offset` in it. */
export interface TextLinks {
  offset: number
  length: number
  layerIds: readonly string[]
}

/** Text put in place of a range, or at a point when the range is empty. */
export interface TextEdit extends TextRange {
  text: string
  /** The new elements in the text, to link to their layers. */
  links?: TextLinks[]
  /** Blocks of the old text it keeps: their range there, and their offset in the new text. */
  kept?: Array<TextRange & { offset: number }>
}

/**
 * The edits that bring canvas changes into the code, gathered in positions of the current
 * document and made as one transaction. They never overlap; those at one point go in the order
 * they came.
 */
export class PatchDraft {
  private readonly edits: TextEdit[] = []
  private readonly rewritten: TextRange[] = []
  private readonly stale: StaleCode[] = []

  constructor(readonly state: EditorState) {}

  /** Changes the code; no text removes it. */
  replace({ from, to }: TextRange, text = '', written: Pick<TextEdit, 'links' | 'kept'> = {}) {
    this.edits.push({ from, to, text, ...written })
  }

  /** Marks code that stays as written though its layer changed. */
  leave(code: StaleCode) {
    this.stale.push(code)
  }

  /** The elements in a range move or go: edits of their own would clash with that. */
  settle({ from, to }: TextRange) {
    this.rewritten.push({ from, to })
  }

  isSettled({ from, to }: TextRange): boolean {
    return this.rewritten.some((range) => range.from <= from && to <= range.to)
  }

  /** The transaction, with the links and markers that describe the code it leaves. */
  finish(): TransactionSpec & { effects: StateEffect<unknown>[] } {
    // Text put at the start of a range goes before what replaces the range.
    const edits = this.edits.toSorted((a, b) => a.from - b.from || a.to - b.to)
    const changes = this.state.changes(
      edits.map(({ from, to, text }) => ({ from, to, insert: text }))
    )
    const effects: StateEffect<unknown>[] = []
    if (this.stale.length > 0) {
      const mapped = this.stale.map((code) => ({
        ...code,
        from: changes.mapPos(code.from, 1),
        to: changes.mapPos(code.to, -1)
      }))
      effects.push(markStale.of(mapped))
    }

    const moved: MovedBlock[] = []
    /** How much longer the edits so far made the document. */
    let grown = 0
    for (const { from, to, text, links = [], kept = [] } of edits) {
      const start = from + grown
      for (const { offset, length, layerIds } of links) {
        const at = start + offset
        effects.push(linkWritten.of({ from: at, to: at + length, layerIds }))
      }
      for (const { offset, ...block } of kept) moved.push({ ...block, newFrom: start + offset })
      grown += text.length - (to - from)
    }
    if (moved.length === 0) return { changes, effects }

    effects.push(blocksMoved.of(moved))
    const place = (pos: number) => followMove(moved, changes, pos)
    const { ranges, mainIndex } = this.state.selection
    const selection = EditorSelection.create(
      ranges.map(({ anchor, head }) => EditorSelection.range(place(anchor), place(head))),
      mainIndex
    )
    return { changes, effects, selection }
  }
}
