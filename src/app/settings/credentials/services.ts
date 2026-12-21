import type { CredentialManager, CredentialResolver, CredentialStore } from './types'

/** Splits a store in two, so that no code both reads secrets and changes them. */
export function createCredentialServices(store: CredentialStore): {
  manager: CredentialManager
  resolver: CredentialResolver
} {
  return {
    resolver: { resolve: (reference) => store.read(reference) },
    manager: {
      // Asked each time: the store behind this one can be switched.
      get backend() {
        return store.backend
      },
      availability: () => store.availability(),
      status: (reference) => store.status(reference),
      set: (reference, secret) => store.write(reference, secret),
      clear: (reference) => store.remove(reference)
    }
  }
}
