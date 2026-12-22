import type { CharacterStyleOverride, TextHyperlink, TextListType } from '@kalka/scene-graph'

/** What pointer input does to the text being edited: place, extend or widen the selection. */
export interface TextCaretControl {
  selectAll(): void
  /** Node-local coordinates. */
  selectWordAt(x: number, y: number): void
  /** Node-local coordinates; `extend` keeps the anchor, as a shift-click or a drag does. */
  setCursorAt(x: number, y: number, extend?: boolean): void
}

/**
 * Text editing done outside the canvas renderer, such as the DOM scene's editor in the page.
 * While installed, the editor's own text engine stays idle: this edits the layer in place and
 * keeps its `text` and `styleRuns` up to date in the graph as the user types.
 */
export interface ExternalTextEditor extends TextCaretControl {
  start(nodeId: string): void
  /** Ends the edit; the graph already holds what was typed. */
  stop(): void
  /**
   * Gives the selected characters this style, as Figma does with a range selected; false when
   * no characters are selected, so the change belongs to the whole layer.
   */
  styleSelection?(style: CharacterStyleOverride): boolean
  /** Sets the list of the paragraphs the selection touches, or takes them out of it. */
  listSelection?(type: TextListType): boolean
  /**
   * The link the selection starts in, null outside any link. A caret in a link selects the whole
   * link, as Figma does before editing it.
   */
  selectLink?(): TextHyperlink | null
  /** Gives the text being edited the keyboard again, as after a dialog opened over it. */
  focus?(): void
}
