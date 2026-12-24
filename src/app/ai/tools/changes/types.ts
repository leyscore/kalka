/** What one AI edit did to its page, kept with the chat history for review in the transcript. */
export interface ToolChange {
  toolCallId: string
  /** The page, and its outermost layers that were added, removed or changed. */
  pageId: string
  nodeIds: string[]
  /** Their source around the edit. */
  jsx: Record<'before' | 'after', string>
  /** Drawn afterwards, and only if Settings asks for pictures. */
  images?: ToolChangeImages
}

/**
 * The changed region in pictures, each null when that state had nothing to show. `highlight` is
 * the one after the edit with the pixels that changed marked, `changedRatio` being their share.
 */
export type ToolChangeImages = Record<'before' | 'after' | 'highlight', Blob | null> &
  Record<'width' | 'height' | 'changedRatio', number>
