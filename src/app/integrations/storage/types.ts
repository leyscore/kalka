import type { CredentialResolver } from '@/app/settings/credentials/types'

/** Names a storage service in preferences, credentials and saved documents. */
export type StorageProviderID = string

/** Which stored document an open one is saved to. */
export interface StorageDocumentBinding {
  providerId: StorageProviderID
  documentId: string
}

export interface StorageDocumentMetadata {
  name: string
  updatedAt: string
}

export interface StorageDocument extends StorageDocumentMetadata {
  id: string
  /** Whether the name and date are the ones saved with the document, rather than guesses. */
  metadataAuthoritative?: boolean
}

export interface StorageTransferProgress {
  transferredBytes: number
  /** Null when the service does not say. */
  totalBytes: number | null
}

export interface StorageConnectionResult {
  ok: boolean
  message: string
}

/** A value read with the revision a later conditional write names. */
export interface LibraryObjectValue {
  bytes: Uint8Array | null
  etag: string | null
}

export interface LibraryObjectWriteOptions {
  /** Writes only over this revision. */
  ifMatch?: string
  /** `*` writes only where there is nothing yet. */
  ifNoneMatch?: '*'
}

/** Plain objects by key, in which component libraries are published. */
export interface LibraryObjectStore {
  listObjects(prefix: string): Promise<{ key: string }[]>
  getObject(key: string): Promise<Uint8Array | null>
  /** Absent where the service has no revisions, so nothing published can be replaced. */
  getObjectValue?(key: string): Promise<LibraryObjectValue>
  putObject(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    conditions?: LibraryObjectWriteOptions
  ): Promise<void>
}

/** A connection to the place a team keeps its documents. */
export interface StorageAdapter {
  testConnection(): Promise<StorageConnectionResult>

  /** The newest first. */
  listDocuments(): Promise<StorageDocument[]>
  getDocument(
    id: string,
    onProgress?: (progress: StorageTransferProgress) => void,
    signal?: AbortSignal
  ): Promise<Uint8Array>
  putDocument(id: string, bytes: Uint8Array, metadata: StorageDocumentMetadata): Promise<void>
  /** Also succeeds for a document that is already gone. */
  deleteDocument(id: string): Promise<void>

  getThumbnail?(id: string): Promise<Uint8Array | null>
  putThumbnail?(id: string, bytes: Uint8Array): Promise<void>

  libraryObjects?: LibraryObjectStore
}

/** A setting whose value anyone may see. */
export interface StoragePreferenceField extends StorageCredentialField {
  kind: 'text' | 'url'
}

/** A setting whose value only the credential store holds. */
export interface StorageCredentialField {
  id: string
  required?: boolean
  placeholder?: string
}

/** What a service may ask for while it is used: its own settings, and no others. */
export interface StorageProviderRuntime {
  preferences: Readonly<Record<string, string>>
  resolveCredential(field: string): Promise<string | null>
}

export interface StorageProvider {
  id: StorageProviderID
  label: string
  description: string
  preferenceFields: readonly StoragePreferenceField[]
  credentialFields: readonly StorageCredentialField[]
  createAdapter(runtime: StorageProviderRuntime): StorageAdapter
}

/** Where the values of a service's settings come from. */
export interface StorageSettingsSource {
  preferences: Readonly<Record<string, string>>
  credentials: CredentialResolver
  /** Whose credentials these are, for someone with several accounts. */
  profileId?: string
}
