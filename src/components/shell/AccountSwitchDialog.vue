<script setup lang="ts">
import { computed } from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import type { ServerAccountSummary } from '@/app/collab/server/account'
import { accountSwitchOpen, pendingAccountSwitch } from '@/app/shell/launch/account-switch'
import { AppConfirmationDialog } from '@/components/ui/dialog'

/** Asks before a launch link signs this editor in as someone else. */
const messages = useCollaborationMessages()

const nameOf = ({ email, serverName }: ServerAccountSummary) => `${email} (${serverName})`
const description = computed(() => {
  const pending = pendingAccountSwitch.value
  if (!pending) return ''
  const { current, next } = pending
  return messages.value.serverLaunchSwitchBody({ current: nameOf(current), next: nameOf(next) })
})
</script>

<template>
  <AppConfirmationDialog
    v-model:open="accountSwitchOpen"
    :heading="messages.serverLaunchSwitchTitle"
    :description="description"
    :cancel-label="messages.serverLaunchSwitchKeep"
    :confirm-label="messages.serverLaunchSwitchConfirm"
    tone="warning"
    @confirm="pendingAccountSwitch?.answer(true)"
  />
</template>
