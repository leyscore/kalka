/** Names one secret: which integration it opens, whose profile it is, and which field it fills. */
export interface CredentialRef {
  integrationId: string
  profileId: string
  field: string
}

/** Where secrets are kept: the system keychain, this browser, or memory until the page closes. */
export type CredentialBackend = 'native' | 'browser' | 'memory'

type Obstacle = 'locked' | 'unavailable'
export type CredentialStoreAvailability = 'available' | Obstacle
export type CredentialStatus = 'configured' | 'missing' | Obstacle
export type CredentialErrorCode = 'invalid-reference' | 'invalid-value' | 'failed' | Obstacle

/** What every store throws. Its message says what failed, never which secret or its value. */
export class CredentialStoreError extends Error {
  override readonly name = 'CredentialStoreError'

  constructor(
    readonly code: CredentialErrorCode,
    message: string
  ) {
    super(message)
  }
}

export interface CredentialStore {
  readonly backend: CredentialBackend
  availability(): Promise<CredentialStoreAvailability>
  status(reference: CredentialRef): Promise<CredentialStatus>
  read(reference: CredentialRef): Promise<string | null>
  write(reference: CredentialRef, value: string): Promise<void>
  remove(reference: CredentialRef): Promise<void>
}

/** What Settings gets: it can tell whether a secret is there and replace it, never read it. */
export interface CredentialManager extends Pick<
  CredentialStore,
  'backend' | 'availability' | 'status'
> {
  set: CredentialStore['write']
  clear: CredentialStore['remove']
}

/** What the code that signs a request gets: the secret, and no way to change it. */
export interface CredentialResolver {
  resolve: CredentialStore['read']
}
