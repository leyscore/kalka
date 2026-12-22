<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import type { WebMCPMode } from '@/app/automation/webmcp/policy'
import type { WebMCPRuntimeState } from '@/app/automation/webmcp/service'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsLink from '@/components/settings/layout/SettingsLink.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { browserAccess } from '@/theme/settings/mcp'

/** What the browser's own assistant may do in Kalka, where the browser has one. */
const GUIDE =
  'https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md#webmcp'
const { state } = defineProps<{ state: WebMCPRuntimeState }>()
const mode = defineModel<WebMCPMode>({ required: true })
const automation = useAutomationMessages()
const ui = browserAccess()

const levels = computed(() => {
  const say = automation.value
  return [
    { value: 'off' as const, label: say.accessOff, words: say.accessOffDescription },
    { value: 'inspect' as const, label: say.accessInspect, words: say.accessInspectDescription },
    { value: 'edit' as const, label: say.accessEdit, words: say.accessEditDescription }
  ]
})
const level = computed(() => levels.value.find(({ value }) => value === mode.value))

const status = computed(() => {
  const say = automation.value
  switch (state.status) {
    case 'off':
      return { text: say.statusStopped }
    case 'starting':
      return { text: say.statusStarting }
    case 'ready':
      return { text: say.statusRunning, detail: `${say.tools}: ${state.toolCount}` }
    // Few browsers have it, so its absence is worth knowing but is nothing to fix.
    case 'unsupported':
      return { text: say.webmcpUnsupported, tone: 'info' as const }
    case 'error':
      return { text: say.statusError, tone: 'error' as const }
  }
})
const detail = computed(() => state.error || status.value.detail)
</script>

<template>
  <SettingsSection data-slot="webmcp-settings">
    <template #title>WebMCP</template>
    <template #description>{{ automation.webmcpDescription }}</template>
    <SettingsGroup>
      <SettingsRow :label="automation.browserAccess">
        <AppSelect v-model="mode" :options="levels" :label="automation.browserAccess" />
      </SettingsRow>
      <p :class="ui.words()">{{ level?.words }}</p>
    </SettingsGroup>
    <AppAlert v-if="status.tone" :tone="status.tone" :heading="status.text" :description="detail" />
    <div v-else :class="ui.state()" role="status">
      <p>{{ status.text }}</p>
      <p v-if="detail" :class="ui.detail()">{{ detail }}</p>
    </div>
    <SettingsLink :href="GUIDE">{{ automation.webmcpSetup }}</SettingsLink>
  </SettingsSection>
</template>
