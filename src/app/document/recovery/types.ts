/** What recovery keeps of a document, besides its bytes. Rows hold it as is: format version 1. */
export interface RecoverySnapshotMeta {
  id: string
  documentName: string
  /** ISO 8601. */
  updatedAt: string
  byteLength: number
  formatVersion: 1
  /** The `.fig` or `.kalka` file the document was opened from, when it had one. */
  sourcePath?: string
}

export type RecoverySnapshot = RecoverySnapshotMeta & { figBytes: Uint8Array }

/** A snapshot to keep; its date, size and format are recovery's to fill in. */
export type RecoverySnapshotInput = Pick<RecoverySnapshot, 'id' | 'documentName' | 'figBytes'> & {
  sourcePath?: string | null
}

/** Where snapshots lie. It keeps and returns what it is given; the rules are the store's. */
export interface SnapshotShelf {
  rows(): Promise<RecoverySnapshotMeta[]>
  find(id: string): Promise<RecoverySnapshot | null>
  put(snapshot: RecoverySnapshot): Promise<void>
  /** Drops one snapshot, or every one. */
  drop(id?: string): Promise<void>
}
