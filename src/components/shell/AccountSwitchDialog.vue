<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { ServerAccountSummary } from '@/app/collab/server/account'
import { accountSwitch } from '@/app/shell/launch/account-switch'
import { AppConfirmationDialog } from '@/components/ui/dialog'

/** Asks before a link from Kalka Cloud signs this editor in as someone else. */
const { collaboration } = useI18n()

const nameAccount = ({ email, serverName }: ServerAccountSummary) => `${email} (${serverName})`

const description = computed(() => {
  const request = accountSwitch.value
  if (!request) return ''
  return collaboration.value.serverLaunchSwitchBody({
    current: nameAccount(request.current),
    next: nameAccount(request.next)
  })
})

function keepAccount(open: boolean): void {
  if (open) return
  const request = accountSwitch.value
  // The confirm button closes the dialog too: its answer, given in the same click, wins.
  setTimeout(() => request?.answer(false))
}
</script>

<template>
  <AppConfirmationDialog
    :open="accountSwitch !== null"
    tone="warning"
    :heading="collaboration.serverLaunchSwitchTitle"
    :description="description"
    :confirm-label="collaboration.serverLaunchSwitchConfirm"
    :cancel-label="collaboration.serverLaunchSwitchKeep"
    @update:open="keepAccount"
    @confirm="accountSwitch?.answer(true)"
  />
</template>
