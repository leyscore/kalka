<script setup lang="ts">
import { useAIMessages, useAutomationMessages } from '@kalka/vue'

import type { ReferenceLibrary } from '@/app/integrations/mcp/libraries'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { libraryList } from '@/theme/references/libraries'

import LibraryMark from './LibraryMark.vue'
import { useLibraryWords } from './words'

/**
 * The design-reference libraries, one per row: Connect until the agent can use it, then a switch.
 * In Settings, a row also opens its connection.
 */
const { libraries, place } = defineProps<{
  libraries: readonly ReferenceLibrary[]
  place: 'menu' | 'settings' | 'welcome'
}>()
const emit = defineEmits<{
  connect: [library: ReferenceLibrary]
  turn: [library: ReferenceLibrary, on: boolean]
  edit: [connection: string]
}>()

const ai = useAIMessages()
const automation = useAutomationMessages()
const about = useLibraryWords()
const ui = libraryList({ place })
</script>

<template>
  <div
    v-for="library in libraries"
    :key="library.key"
    :class="ui.row()"
    :data-library="library.key"
    :data-state="library.state"
    data-slot="reference-library"
  >
    <LibraryMark :library="library.key" />
    <div :class="ui.words()">
      <span :class="ui.name()">{{ library.name }}</span>
      <span :class="ui.hint()">{{ about(library) }}</span>
      <span v-if="library.error" :class="ui.error()" role="alert">{{ library.error }}</span>
      <span
        v-else-if="
          place !== 'menu' && (library.state === 'available' || library.state === 'connecting')
        "
        :class="ui.hint()"
      >
        {{ library.paid ? automation.suggestedPaid : automation.suggestedFree }}
      </span>
    </div>
    <div :class="ui.controls()">
      <IconButton
        v-if="place === 'settings' && library.connection"
        size="sm"
        :label="automation.libraryConnection({ name: library.name })"
        @click="emit('edit', library.connection)"
      >
        <icon-hugeicons-settings-01 class="size-3.5" />
      </IconButton>
      <AppSwitch
        v-if="library.state === 'connected' || library.state === 'off'"
        :model-value="library.state === 'connected'"
        :label="library.name"
        @update:model-value="emit('turn', library, $event)"
      />
      <AppButton
        v-else
        variant="soft"
        :aria-label="`${ai.libraryConnect}: ${library.name}`"
        :loading="library.state === 'connecting'"
        @click="emit('connect', library)"
      >
        {{ ai.libraryConnect }}
      </AppButton>
    </div>
  </div>
</template>
