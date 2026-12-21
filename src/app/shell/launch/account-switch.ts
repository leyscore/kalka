import { computed, shallowRef } from 'vue'

import type { ServerAccountSummary } from '@/app/collab/server/account'
import { createDeferred } from '@/app/runtime/deferred'

interface AccountSwitch {
  current: ServerAccountSummary
  next: ServerAccountSummary
  answer: (agreed: boolean) => void
}

/** A launch link that would sign in as someone else waits here for the person to say yes. */
export const pendingAccountSwitch = shallowRef<AccountSwitch | null>(null)

export const accountSwitchOpen = computed({
  get: () => pendingAccountSwitch.value !== null,
  set(open) {
    const closing = pendingAccountSwitch.value
    if (open || !closing) return
    // Closing without the confirm button keeps the account; a confirm in the same click wins.
    setTimeout(() => {
      closing.answer(false)
      pendingAccountSwitch.value = null
    }, 0)
  }
})

export function confirmAccountSwitch(
  current: ServerAccountSummary,
  next: ServerAccountSummary
): Promise<boolean> {
  const { promise, resolve } = createDeferred<boolean>()
  pendingAccountSwitch.value = { current, next, answer: resolve }
  return promise
}
