import { credentialKey, validateCredentialValue } from './reference'
import type { CredentialRef, CredentialStore } from './types'

/** Secrets that last as long as the page, for a person who asked not to be remembered. */
export class MemoryCredentialStore implements CredentialStore {
  readonly backend = 'memory'
  readonly #secrets = new Map<string, string>()

  async availability() {
    return 'available' as const
  }

  async status(reference: CredentialRef) {
    return this.#secrets.has(credentialKey(reference)) ? 'configured' : 'missing'
  }

  async read(reference: CredentialRef) {
    return this.#secrets.get(credentialKey(reference)) ?? null
  }

  async write(reference: CredentialRef, secret: string) {
    validateCredentialValue(secret)
    this.#secrets.set(credentialKey(reference), secret)
  }

  async remove(reference: CredentialRef) {
    this.#secrets.delete(credentialKey(reference))
  }
}
