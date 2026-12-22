/** What one AI edit did to its page, kept with the chat history for review in the transcript. */
export interface ToolChange {
  toolCallId: string
  pageId: string
  /** Top-level layers added, removed, or changed. */
  nodeIds: string[]
  jsx: Record<'before' | 'after', string>
  /** Absent while rendering, or when previews are off. */
  images?: ToolChangeImages
}

/** Pictures of the changed region, each null when that state had nothing to show. */
export interface ToolChangeImages extends Record<
  /** `highlight` is the after image with the pixels that changed marked. */
  'before' | 'after' | 'highlight',
  Blob | null
> {
  width: number
  height: number
  /** Share of the region's pixels that differ, from 0 to 1. */
  changedRatio: number
}
