import { ref } from 'vue'

import { useLatest } from '@/app/settings/latest'

/**
 * Asks whether the system keeps Kalka out of the keychain. Asking changes nothing; letting Kalka
 * try again after a refusal is a separate step.
 */
export function createCredentialAccessCheck(isPaused: () => Promise<boolean>) {
  const latest = useLatest()
  const paused = ref(false)
  const checkFailed = ref(false)

  async function check(): Promise<void> {
    const isWanted = latest.begin()
    const [answer] = await Promise.allSettled([isPaused()])
    if (!isWanted()) return
    checkFailed.value = answer.status === 'rejected'
    // No answer is not a refusal.
    paused.value = answer.status === 'fulfilled' && answer.value
  }

  return { paused, checkFailed, check, invalidate: () => latest.supersede() }
}
