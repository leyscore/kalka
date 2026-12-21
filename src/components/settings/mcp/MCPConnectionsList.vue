<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages, useCommonMessages } from '@kalka/vue'

import {
  availableSuggestedMCPConnections,
  mcpConnectionSettings,
  type SuggestedMCPConnection
} from '@/app/integrations/mcp'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import { settingsParts } from '@/theme/settings/layout'

/** The servers Kalka's agent can use, then a few design libraries it could. */
const { busy } = defineProps<{ busy: boolean }>()
const emit = defineEmits<{ add: [suggestion?: SuggestedMCPConnection]; edit: [id: string] }>()
const automation = useAutomationMessages()
const common = useCommonMessages()

const rows = computed(() =>
  mcpConnectionSettings.value.connections.map(({ id, name, enabled, transport }) => ({
    id,
    name,
    place: transport.type === 'stdio' ? transport.command : transport.url,
    state: enabled ? common.value.enabled : common.value.disabled
  }))
)
const suggestions = computed(() =>
  availableSuggestedMCPConnections(mcpConnectionSettings.value.connections)
)
</script>

<template>
  <SettingsSection :aria-busy="busy" data-mcp-connections>
    <template #title>{{ automation.connections }}</template>
    <template #description>{{ automation.connectionsDescription }}</template>
    <AppButton class="self-start" variant="outline" :loading="busy" @click="emit('add')">
      <template #leading><icon-hugeicons-plus class="size-3.5" /></template>
      {{ automation.addConnection }}
    </AppButton>
    <div v-if="rows.length" :class="settingsParts({ gap: 'rows' })">
      <AppActionRow
        v-for="row in rows"
        :key="row.id"
        :disabled="busy"
        @click="emit('edit', row.id)"
      >
        <template #leading><icon-hugeicons-plug class="size-3.5" /></template>
        {{ row.name }}
        <template #description>{{ row.place }}</template>
        <template #trailing>
          <span class="text-xs">{{ row.state }}</span>
          <icon-hugeicons-chevron-right class="size-3.5" />
        </template>
      </AppActionRow>
    </div>
    <AppPlaceholder v-else :label="automation.noConnections" />
  </SettingsSection>

  <SettingsSection v-if="suggestions.length" data-mcp-suggested-connections>
    <template #title>{{ automation.suggestedConnections }}</template>
    <template #description>{{ automation.suggestedConnectionsDescription }}</template>
    <div :class="settingsParts({ gap: 'rows' })">
      <AppActionRow
        v-for="library in suggestions"
        :key="library.key"
        :disabled="busy"
        :data-suggested-connection="library.key"
        @click="emit('add', library)"
      >
        <template #leading><icon-hugeicons-plug class="size-3.5" /></template>
        {{ library.name }}
        <template #description>
          {{ library.paid ? automation.suggestedPaid : automation.suggestedFree }}
        </template>
        <template #trailing><icon-hugeicons-plus class="size-3.5" /></template>
      </AppActionRow>
    </div>
  </SettingsSection>
</template>
