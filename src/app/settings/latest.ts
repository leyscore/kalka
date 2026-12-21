import { tryOnScopeDispose } from '@vueuse/core'

/**
 * Settings read and test things that answer late: a keychain, a server, a sign-in. Only the
 * newest request may report back, and none may once the page that asked is gone.
 */
export function useLatest() {
  let newest = {}
  let gone = false
  tryOnScopeDispose(() => {
    gone = true
  })

  /** Makes every request already under way too late to report. */
  function supersede(): void {
    newest = {}
  }

  return {
    supersede,
    isGone: () => gone,
    /** Starts a request, and tells later whether its answer is still wanted. */
    begin: (): (() => boolean) => {
      const request = {}
      newest = request
      return () => !gone && newest === request
    },
    /** Follows what is under way without superseding it. */
    follow: (): (() => boolean) => {
      const request = newest
      return () => !gone && newest === request
    }
  }
}
