import { ref } from 'vue'

/** Counts the times the keychain may have started or stopped refusing Kalka. */
export const nativeCredentialAccessRevision = ref(0)

/** Has Settings ask again whether the keychain lets Kalka in. */
export function invalidateNativeCredentialAccess(): void {
  nativeCredentialAccessRevision.value += 1
}
