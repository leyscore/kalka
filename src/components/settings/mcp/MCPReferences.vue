<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import { firstLibrary } from '@/app/ai/chat/preferences'
import { useReferenceLibraries } from '@/app/integrations/mcp/libraries'
import LibraryList from '@/components/references/LibraryList.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Where the agent looks for real screens: the libraries, and which one it opens first. */
const emit = defineEmits<{ edit: [connection: string] }>()
const automation = useAutomationMessages()
const { libraries, connect, turn } = useReferenceLibraries()

const inUse = computed(() => libraries.value.filter(({ state }) => state === 'connected'))
/** The favourite, or the first in use while that one is off. */
const first = computed({
  get: () => (inUse.value.find(({ key }) => key === firstLibrary.value) ?? inUse.value[0])?.key,
  set: (key) => {
    if (key) firstLibrary.value = key
  }
})
</script>

<template>
  <SettingsSection data-test-id="settings-mcp-references">
    <template #title>{{ automation.suggestedConnections }}</template>
    <template #description>{{ automation.suggestedConnectionsDescription }}</template>
    <SettingsGroup>
      <LibraryList
        place="settings"
        :libraries="libraries"
        @connect="connect"
        @edit="emit('edit', $event)"
        @turn="turn"
      />
      <SettingsRow
        v-if="first && inUse.length > 1"
        stacked
        :label="automation.firstLibrary"
        :description="automation.firstLibraryDescription"
      >
        <AppSelect
          v-model="first"
          :label="automation.firstLibrary"
          :options="inUse.map(({ key, name }) => ({ value: key, label: name }))"
          data-test-id="settings-first-library"
        />
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
