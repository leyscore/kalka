import { CredentialStoreError, type CredentialRef } from './types'

const LONGEST_SECRET_BYTES = 16 * 1024
/** Names end up in a keychain account, so nothing that could point at another one gets through. */
const NAME = /^[a-z0-9._-]{1,64}$/

/** The name a secret is stored under. Changing it would lose every secret already saved. */
export function credentialKey({ integrationId, profileId, field }: CredentialRef): string {
  const names = [integrationId, profileId, field]
  if (names.some((name) => !NAME.test(name))) {
    throw new CredentialStoreError('invalid-reference', 'Credential reference is invalid')
  }
  return ['v1', ...names].join(':')
}

/** Names a secret, checking the names at once rather than when it is first saved. */
export function credentialRef(
  integrationId: string,
  field: string,
  profileId = 'default'
): CredentialRef {
  const named: CredentialRef = { integrationId, profileId, field }
  credentialKey(named)
  return named
}

export function validateCredentialValue(secret: string): void {
  const { byteLength } = new TextEncoder().encode(secret)
  if (byteLength === 0 || byteLength > LONGEST_SECRET_BYTES) {
    throw new CredentialStoreError('invalid-value', 'Credential value is invalid')
  }
}
