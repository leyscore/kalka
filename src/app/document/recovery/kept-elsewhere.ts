import { toRaw } from 'vue'

/**
 * Documents with nothing to recover from this device, by their editor state: those a Kalka server
 * keeps, where restoring an old copy would set the tab apart from what everyone else at the same
 * address sees, and the onboarding welcome, which the app draws again rather than keeps.
 */
const keptByServer = new WeakSet<object>()

export function keepRecoveryElsewhere(state: object, kept: boolean): void {
  if (kept) keptByServer.add(toRaw(state))
  else keptByServer.delete(toRaw(state))
}

export function isRecoveryKeptElsewhere(state: object): boolean {
  return keptByServer.has(toRaw(state))
}
