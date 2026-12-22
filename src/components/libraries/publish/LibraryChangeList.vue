<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import { libraryChanges } from '@/theme/libraries'

import type { PublishableChange } from './usePublishLibrary'

/** The changes to publish, each with a checkbox, under one for all of those shown. */
const { shown, total, selected, allSelected, loading } = defineProps<{
  shown: PublishableChange[]
  /** How many there are with those the search leaves out. */
  total: number
  selected: ReadonlySet<string>
  allSelected: boolean | 'indeterminate'
  loading: boolean
}>()
const emit = defineEmits<{ select: [key: string, value: boolean]; selectAll: [value: boolean] }>()
const { panels } = useI18n()
const ui = libraryChanges()

const kinds = computed<Record<PublishableChange['kind'], string>>(() => ({
  added: panels.value.libraryChangeAdded,
  removed: panels.value.libraryChangeRemoved,
  renamed: panels.value.libraryChangeRenamed,
  modified: panels.value.libraryChangeModified
}))
</script>

<template>
  <div :class="ui.root()">
    <div :class="ui.header()">
      <AppCheckbox
        :model-value="allSelected"
        :ariaLabel="panels.libraryChanges"
        @update:model-value="emit('selectAll', $event)"
      />
      <span>{{ panels.libraryChanges }}</span>
      <span :class="ui.count()">{{ selected.size }}/{{ total }}</span>
    </div>
    <div v-if="loading" :class="ui.loading()">{{ panels.loading }}</div>
    <AppPlaceholder v-else-if="total === 0" :label="panels.noLibraryAssetChanges" size="compact">
      <template #icon><icon-hugeicons-package-check /></template>
    </AppPlaceholder>
    <AppPlaceholder
      v-else-if="shown.length === 0"
      :label="panels.noLibraryChangesFound"
      size="compact"
    >
      <template #icon><icon-hugeicons-search-x /></template>
    </AppPlaceholder>
    <div v-else :class="ui.list()">
      <label v-for="{ key, name, kind, isSet } in shown" :key="key" :class="ui.row()">
        <AppCheckbox
          :model-value="selected.has(key)"
          :ariaLabel="name"
          @update:model-value="emit('select', key, $event)"
        />
        <span :class="ui.icon()">
          <icon-hugeicons-layout-template v-if="isSet" class="size-4" />
          <icon-hugeicons-component v-else class="size-4" />
        </span>
        <span :class="ui.name()">{{ name }}</span>
        <span :class="ui.kind()">{{ kinds[kind] }}</span>
      </label>
    </div>
  </div>
</template>
