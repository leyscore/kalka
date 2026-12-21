/** Where Kalka kept keys as plain text before it encrypted them. */
export const LEGACY_KEYS = {
  openrouter: 'kalka:openrouter-api-key',
  pexels: 'kalka:pexels-api-key',
  unsplash: 'kalka:unsplash-access-key'
} as const

/** Then came one such key for each AI provider, named after it. */
export const LEGACY_PROVIDER_KEY = 'kalka:ai-key:'

const PERSISTENCE = 'kalka:credential-persistence'

export function browserCredentialStorage(): Storage | null {
  return 'window' in globalThis ? window.localStorage : null
}

/** The provider each plain-text key under the later naming belongs to. */
export function legacyProviderNames(storage: Storage): string[] {
  return Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '')
    .filter((name) => name.startsWith(LEGACY_PROVIDER_KEY))
    .map((name) => name.slice(LEGACY_PROVIDER_KEY.length))
}

/** Whether this browser still holds a key from before they were encrypted. */
export function hasLegacyCredentialStorage(): boolean {
  const storage = browserCredentialStorage()
  if (!storage) return false
  const named = Object.values(LEGACY_KEYS).some((name) => storage.getItem(name))
  return named || legacyProviderNames(storage).length > 0
}

/** Keys are remembered unless the person asked for this visit only. */
export function browserRemembersCredentials(): boolean {
  const storage = browserCredentialStorage()
  return storage !== null && storage.getItem(PERSISTENCE) !== 'session'
}

export function setBrowserRemembersCredentials(remembered: boolean): void {
  browserCredentialStorage()?.setItem(PERSISTENCE, remembered ? 'remembered' : 'session')
}
