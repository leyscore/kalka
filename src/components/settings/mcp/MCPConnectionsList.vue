<script setup lang="ts">
import { createReusableTemplate } from '@vueuse/core'
import { computed } from 'vue'

import { useAutomationMessages, useCommonMessages } from '@kalka/vue'

import { isReferenceLibrary, mcpConnectionSettings } from '@/app/integrations/mcp'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import { settingsParts } from '@/theme/settings/layout'

/** The servers Kalka's agent can use, besides the design libraries, which have a part of their own. */
const { busy } = defineProps<{ busy: boolean }>()
const emit = defineEmits<{ add: []; edit: [id: string] }>()
const [DefineAddButton, AddButton] = createReusableTemplate({ inheritAttrs: true })
const automation = useAutomationMessages()
const common = useCommonMessages()

const rows = computed(() =>
  mcpConnectionSettings.value.connections
    .filter((connection) => !isReferenceLibrary(connection))
    .map(({ id, name, enabled, transport }) => ({
      id,
      name,
      place: transport.type === 'stdio' ? transport.command : transport.url,
      state: enabled ? common.value.enabled : common.value.disabled
    }))
)
</script>

<template>
  <DefineAddButton>
    <AppButton variant="outline" :loading="busy" @click="emit('add')">
      <template #leading><icon-hugeicons-plus class="size-3.5" /></template>
      {{ automation.addConnection }}
    </AppButton>
  </DefineAddButton>
  <SettingsSection :aria-busy="busy" data-mcp-connections>
    <template #title>{{ automation.connections }}</template>
    <template #description>{{ automation.connectionsDescription }}</template>
    <SettingsGroup v-if="rows.length === 0">
      <SettingsRow :label="automation.noConnections">
        <AddButton />
      </SettingsRow>
    </SettingsGroup>
    <template v-else>
      <div :class="settingsParts({ gap: 'rows' })">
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
      <AddButton class="self-start" />
    </template>
  </SettingsSection>
</template>
