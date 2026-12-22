import { shallowRef } from 'vue'

import type { ServerAccountSummary } from '@/app/collab/server/account'
import { createDeferred } from '@/app/runtime/deferred'

interface AccountSwitch {
  current: ServerAccountSummary
  next: ServerAccountSummary
  answer: (agreed: boolean) => void
}

/**
 * A launch link that would sign in as someone else, waiting for the person's answer in
 * `AccountSwitchDialog.vue`.
 */
export const accountSwitch = shallowRef<AccountSwitch | null>(null)

export function askAccountSwitch(
  current: ServerAccountSummary,
  next: ServerAccountSummary
): Promise<boolean> {
  const agreed = createDeferred<boolean>()
  accountSwitch.value = {
    current,
    next,
    answer: (yes) => {
      agreed.resolve(yes)
      accountSwitch.value = null
    }
  }
  return agreed.promise
}
