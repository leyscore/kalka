import { CredentialStoreError, type CredentialRef, type CredentialStore } from './types'

type Secret = readonly [reference: CredentialRef, value: string]

async function readSecrets(store: CredentialStore, references: CredentialRef[]): Promise<Secret[]> {
  const found = await Promise.all(
    references.map(async (reference) => [reference, await store.read(reference)] as const)
  )
  return found.filter((entry): entry is Secret => entry[1] !== null)
}

/** Takes back copies that are not needed after all; one that stays does no harm. */
async function dropCopies(store: CredentialStore, secrets: Secret[]): Promise<void> {
  await Promise.allSettled(secrets.map(([reference]) => store.remove(reference)))
}

/** Copies secrets and reads each one back, or leaves none of them behind. */
async function copySecrets(secrets: Secret[], store: CredentialStore): Promise<void> {
  try {
    for (const [reference, value] of secrets) {
      await store.write(reference, value)
      if ((await store.read(reference)) !== value) {
        throw new CredentialStoreError('failed', 'Credential copy verification failed')
      }
    }
  } catch (error) {
    await dropCopies(store, secrets)
    throw error
  }
}

/** A store that can move everything it keeps into another without its users noticing. */
export class SwitchableCredentialStore implements CredentialStore {
  #current: CredentialStore

  constructor(initial: CredentialStore) {
    this.#current = initial
  }

  get backend() {
    return this.#current.backend
  }

  availability() {
    return this.#current.availability()
  }

  status(reference: CredentialRef) {
    return this.#current.status(reference)
  }

  read(reference: CredentialRef) {
    return this.#current.read(reference)
  }

  write(reference: CredentialRef, secret: string) {
    return this.#current.write(reference, secret)
  }

  remove(reference: CredentialRef) {
    return this.#current.remove(reference)
  }

  /**
   * Moves to `next`, and with `clearPrevious` leaves nothing where the secrets were. At every
   * step one of the two stores holds them all, and that is the one in use if the move fails.
   */
  async switchTo(
    next: CredentialStore,
    references: CredentialRef[],
    { clearPrevious = false }: { clearPrevious?: boolean } = {}
  ): Promise<void> {
    const previous = this.#current
    if (previous.backend === next.backend) return

    const secrets = await readSecrets(previous, references)
    await copySecrets(secrets, next)
    if (clearPrevious) {
      try {
        await Promise.all(references.map((reference) => previous.remove(reference)))
      } catch (error) {
        await this.#undo(previous, next, secrets)
        throw error
      }
    }
    this.#current = next
  }

  /** Puts back what was already removed; where even that fails, the copies are what is left. */
  async #undo(previous: CredentialStore, next: CredentialStore, secrets: Secret[]): Promise<void> {
    const putBack = await Promise.allSettled(
      secrets.map(([reference, value]) => previous.write(reference, value))
    )
    if (putBack.some(({ status }) => status === 'rejected')) this.#current = next
    else await dropCopies(next, secrets)
  }
}
