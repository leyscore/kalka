/** A document as a list of documents shows it. */
export interface DocumentWorkspaceItem {
  id: string
  name: string
  /** Changes whenever the document does, which makes its preview out of date. */
  updatedAt: string
}

/** Where documents come from: files on disk, a storage bucket, a server. */
export interface DocumentWorkspaceSource<Item extends DocumentWorkspaceItem> {
  /** Every document there is, or null when the list could not change. */
  refresh(): Promise<Item[] | null>
  /** A document's picture, or null when it has none. */
  loadPreview(id: string): Promise<Uint8Array | null>
  /** Calls the listener when documents change at the source; returns how to stop that. */
  subscribe?(listener: () => void): () => void
}

export interface DocumentPreviewOptions {
  /** How many previews load at once: 6 unless set. */
  previewConcurrency?: number
  /** The kind of picture `loadPreview` gives: PNG unless set. */
  previewMimeType?: string
  onPreviewError?: (id: string, error: unknown) => void
}

export interface UseDocumentWorkspaceOptions<
  Item extends DocumentWorkspaceItem
> extends DocumentPreviewOptions {
  source: DocumentWorkspaceSource<Item>
  /** Milliseconds between two reads of the list while the page is visible; off unless set. */
  refreshInterval?: number
  /** Reads the list again when the window gets the focus back: on unless set to false. */
  refreshOnFocus?: boolean
  /** The same when the network is back. */
  refreshOnReconnect?: boolean
}
