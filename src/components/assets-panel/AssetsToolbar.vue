<script setup lang="ts">
import { computed } from 'vue'

import { usePanelMessages } from '@kalka/vue'

import LibrariesButton from '@/components/assets-panel/LibrariesButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import type { AssetView } from '@/theme/assets/tile'

/** What narrows the components, where more come from, and how they are laid out. */
const query = defineModel<string>('query', { required: true })
const view = defineModel<AssetView>('view', { required: true })

const messages = usePanelMessages()
const views = computed(() => [
  { value: 'grid', label: messages.value.gridView },
  { value: 'list', label: messages.value.listView }
])
</script>

<template>
  <div class="flex shrink-0 items-center gap-2 px-2 py-2">
    <AppInput
      v-model="query"
      type="search"
      data-test-id="assets-search"
      size="sm"
      class="min-w-0 flex-1"
      :placeholder="messages.searchLocalComponents"
    />
    <LibrariesButton />
    <SegmentedControl
      v-model="view"
      data-test-id="assets-view-toggle"
      :options="views"
      :label="messages.assetView"
      :ui="{ root: 'w-16', item: 'px-1' }"
    >
      <template #option="{ option }">
        <icon-hugeicons-layout-grid v-if="option.value === 'grid'" class="size-3" />
        <icon-hugeicons-list v-else class="size-3" />
      </template>
    </SegmentedControl>
  </div>
</template>
