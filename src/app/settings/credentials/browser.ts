import type { DBSchema, IDBPDatabase } from 'idb'

import { APP_DATABASE_NAMES, connectAppDatabase, defineAppDatabase } from '@/app/storage/idb'

import { createSealingKey, openSecret, sealSecret, type SealedSecret } from './cipher'
import { credentialKey, validateCredentialValue } from './reference'
import { CredentialStoreError, type CredentialRef, type CredentialStore } from './types'

interface SecretsDatabase extends DBSchema {
  credentials: { key: string; value: SealedSecret }
  metadata: { key: string; value: CryptoKey }
}

type Connection = IDBPDatabase<SecretsDatabase>

const SEALING_KEY = 'master-key'

const secretsDatabase = defineAppDatabase<SecretsDatabase>({
  name: APP_DATABASE_NAMES.credentials,
  version: 1,
  callbacks: {
    upgrade(database) {
      for (const store of ['credentials', 'metadata'] as const) {
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store)
      }
    }
  }
})

/**
 * The key this browser seals secrets with, made on first use. Two tabs can both find none and
 * make one: the first saved wins, as a secret sealed with the other could never be opened again.
 */
async function sealingKey(database: Connection): Promise<CryptoKey> {
  const saved = await database.get('metadata', SEALING_KEY)
  if (saved) return saved

  const made = await createSealingKey()
  const saving = database.transaction('metadata', 'readwrite')
  const winner = await saving.store.get(SEALING_KEY)
  if (!winner) await saving.store.put(made, SEALING_KEY)
  await saving.done
  return winner ?? made
}

/** Secrets kept in this browser between visits, encrypted. */
export class BrowserCredentialStore implements CredentialStore {
  readonly backend = 'browser'
  readonly #secrets = connectAppDatabase(secretsDatabase)
  #sealingKey: Promise<CryptoKey> | undefined

  async availability() {
    return this.#secrets.open().then(
      () => 'available' as const,
      () => 'unavailable' as const
    )
  }

  async status(reference: CredentialRef) {
    return (await this.read(reference)) === null ? 'missing' : 'configured'
  }

  async read(reference: CredentialRef) {
    const storedAs = credentialKey(reference)
    return this.#use(async (database) => {
      const sealed = await database.get('credentials', storedAs)
      return sealed ? openSecret(await this.#keyFrom(database), storedAs, sealed) : null
    })
  }

  async write(reference: CredentialRef, secret: string) {
    validateCredentialValue(secret)
    const storedAs = credentialKey(reference)
    await this.#use(async (database) => {
      const sealed = await sealSecret(await this.#keyFrom(database), storedAs, secret)
      await database.put('credentials', sealed, storedAs)
    })
  }

  async remove(reference: CredentialRef) {
    const storedAs = credentialKey(reference)
    await this.#use((database) => database.delete('credentials', storedAs))
  }

  /** Runs one operation. What the browser says went wrong stays here, as it may name secrets. */
  async #use<Result>(operation: (database: Connection) => Promise<Result>): Promise<Result> {
    try {
      return await operation(await this.#secrets.open())
    } catch {
      throw new CredentialStoreError('failed', 'Browser credential operation failed')
    }
  }

  /** Read once and kept, unless reading it failed: the next operation then tries again. */
  async #keyFrom(database: Connection): Promise<CryptoKey> {
    const reading = (this.#sealingKey ??= sealingKey(database))
    try {
      return await reading
    } catch (error) {
      if (this.#sealingKey === reading) this.#sealingKey = undefined
      throw error
    }
  }
}
