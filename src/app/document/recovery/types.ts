/** The document a snapshot is of, as whoever keeps it hands it over. */
interface KeptDocument {
  id: string
  documentName: string
  figBytes: Uint8Array
}

export interface RecoverySnapshotInput extends KeptDocument {
  sourcePath?: string | null
}

/** What recovery keeps of a document. Rows hold it as is, which is format version 1. */
export interface RecoverySnapshot extends KeptDocument {
  formatVersion: 1
  byteLength: number
  /** ISO 8601. */
  updatedAt: string
  /** The `.fig` or `.kalka` file the document was opened from, when it had one. */
  sourcePath?: string
}

/** A snapshot without its bytes, to list. */
export type RecoverySnapshotMeta = Omit<RecoverySnapshot, 'figBytes'>

/** Where snapshots lie. It keeps and returns what it is given; the rules are the store's. */
export interface SnapshotShelf {
  rows(): Promise<RecoverySnapshotMeta[]>
  find(id: string): Promise<RecoverySnapshot | null>
  put(snapshot: RecoverySnapshot): Promise<void>
  /** Drops one snapshot, or every one. */
  drop(id?: string): Promise<void>
}
