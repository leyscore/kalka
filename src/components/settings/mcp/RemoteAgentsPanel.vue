<script setup lang="ts">
import { useNow } from '@vueuse/core'
import { computed, onMounted, ref, watch } from 'vue'

import { useAutomationMessages, useCommonMessages, useI18n } from '@kalka/vue'

import { remoteActivity, remoteLastRequest } from '@/app/automation/remote/activity'
import {
  refreshRemoteAgents,
  remoteAgents,
  remoteAgentsAvailable,
  remoteAgentsEnabled,
  remoteRelayStatus,
  revokeRemoteAgent
} from '@/app/automation/remote/service'
import { serverAccount } from '@/app/collab/server/account'
import { openSettings } from '@/app/settings/open'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppCopyField from '@/components/ui/input/AppCopyField.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

const automation = useAutomationMessages()
const common = useCommonMessages()
const { locale } = useI18n()
const removing = ref<string | null>(null)
const removeFailed = ref(false)

const DATE_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }
const TIME_FORMAT: Intl.DateTimeFormatOptions = { timeStyle: 'medium' }
/** How long after its last request an agent still counts as working. */
const WORKING_MS = 15_000
const now = useNow({ interval: 1000 })

/** The agent that sent a request in the last few seconds, to say who is at work. */
const workingAgent = computed(() => {
  const last = remoteLastRequest.value
  if (!last || now.value.getTime() - last.at > WORKING_MS) return null
  return last.agent ?? automation.value.remoteUnknownAgent
})

const statusMessage = computed(() =>
  remoteRelayStatus.value === 'connected' && workingAgent.value
    ? automation.value.remoteWorking({ name: workingAgent.value })
    : {
        off: automation.value.remoteStatusOff,
        connecting: automation.value.remoteStatusConnecting,
        connected: automation.value.remoteStatusConnected,
        retrying: automation.value.remoteStatusRetrying,
        replaced: automation.value.remoteStatusReplaced,
        'signed-out': automation.value.remoteStatusSignedOut
      }[remoteRelayStatus.value]
)

function activityLine(agent: string | null, at: number): string {
  return automation.value.remoteActivityEntry({
    agent: agent ?? automation.value.remoteUnknownAgent,
    date: new Date(at).toLocaleTimeString(locale.value, TIME_FORMAT)
  })
}
const mcpURL = computed(
  () => remoteAgents.data?.mcpUrl ?? (serverAccount.value ? `${serverAccount.value.url}/mcp` : '')
)

function lastUsed(at: number | null): string {
  return at === null
    ? automation.value.remoteNeverUsed
    : automation.value.remoteLastUsed({
        date: new Date(at).toLocaleString(locale.value, DATE_FORMAT)
      })
}

async function remove(id: string): Promise<void> {
  removing.value = id
  removeFailed.value = !(await revokeRemoteAgent(id))
  removing.value = null
}

onMounted(() => void refreshRemoteAgents())
// The list follows the account, and a new connection shows the agents allowed meanwhile.
watch(
  () => [serverAccount.value?.url, remoteRelayStatus.value === 'connected'] as const,
  () => void refreshRemoteAgents()
)
</script>

<template>
  <SettingsSection data-test-id="settings-mcp-remote-agents">
    <template #title>{{ automation.remoteTitle }}</template>
    <template #description>{{ automation.remoteDescription }}</template>
    <AppAlert v-if="!remoteAgentsAvailable" :heading="automation.remoteDesktopOnly" />
    <AppAlert v-else-if="!serverAccount" :heading="automation.remoteSignIn">
      <template #actions>
        <AppButton size="xs" variant="outline" @click="openSettings('server')">{{
          automation.remoteSignInAction
        }}</AppButton>
      </template>
    </AppAlert>
    <AppAlert
      v-else-if="remoteAgents.unsupported"
      tone="warning"
      :heading="automation.remoteUnsupported"
    />
    <template v-else>
      <SettingsGroup>
        <SettingsRow
          :label="automation.remoteToggle"
          :description="automation.remoteToggleDescription"
        >
          <AppSwitch
            v-model="remoteAgentsEnabled"
            :label="automation.remoteToggle"
            data-test-id="settings-mcp-remote-agents-toggle"
          />
        </SettingsRow>
        <template v-if="remoteAgentsEnabled">
          <SettingsRow :label="automation.remoteConnection">
            <span class="text-[13px] text-surface" role="status">{{ statusMessage }}</span>
          </SettingsRow>
          <div class="px-4 py-2.5">
            <p class="mb-1 text-xs font-medium text-surface">{{ automation.remoteAddress }}</p>
            <AppCopyField
              look="plain"
              :value="mcpURL"
              :copy-label="common.copy"
              :copied-label="common.copied"
            />
            <p class="mt-1 text-[11px] leading-relaxed text-muted">
              {{ automation.remoteAddressHint }}
            </p>
          </div>
        </template>
      </SettingsGroup>
      <AppAlert
        v-if="remoteRelayStatus === 'signed-out'"
        tone="warning"
        :heading="automation.remoteStatusSignedOut"
      >
        <template #actions>
          <AppButton size="xs" variant="outline" @click="openSettings('server')">{{
            automation.remoteSignInAction
          }}</AppButton>
        </template>
      </AppAlert>
      <AppAlert v-if="remoteAgents.failed" tone="warning" :heading="automation.remoteLoadFailed" />
      <AppAlert v-if="removeFailed" tone="error" :heading="automation.remoteRemoveFailed" />
      <SettingsGroup v-if="remoteAgents.data" data-test-id="settings-mcp-remote-agents-list">
        <div class="px-4 pt-2.5 text-xs font-medium text-surface">
          {{ automation.remoteAllowed }}
        </div>
        <p v-if="remoteAgents.data.grants.length === 0" class="px-4 pb-2.5 text-[13px] text-muted">
          {{ automation.remoteNone }}
        </p>
        <SettingsRow
          v-for="grant in remoteAgents.data.grants"
          :key="grant.id"
          :label="grant.clientName"
          :description="lastUsed(grant.lastUsedAt)"
        >
          <AppButton
            size="xs"
            variant="outline"
            :loading="removing === grant.id"
            data-test-id="settings-mcp-remote-agent-remove"
            @click="remove(grant.id)"
            >{{ automation.remoteRemove }}</AppButton
          >
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup v-if="remoteAgentsEnabled" data-test-id="settings-mcp-remote-activity">
        <div class="px-4 pt-2.5">
          <p class="text-xs font-medium text-surface">{{ automation.remoteActivity }}</p>
          <p class="text-[11px] leading-relaxed text-muted">{{ automation.remoteActivityHint }}</p>
        </div>
        <p v-if="remoteActivity.length === 0" class="px-4 pb-2.5 text-[13px] text-muted">
          {{ automation.remoteActivityNone }}
        </p>
        <SettingsRow
          v-for="entry in remoteActivity"
          :key="entry.id"
          :label="entry.tool"
          :description="activityLine(entry.agent, entry.at)"
        >
          <span v-if="entry.failed" class="text-[12px] text-error">{{
            automation.remoteActivityFailed
          }}</span>
        </SettingsRow>
      </SettingsGroup>
    </template>
  </SettingsSection>
</template>
