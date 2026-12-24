<script setup lang="ts">
import { usePanelMessages } from '@kalka/vue'

import LibrariesButton from '@/components/assets-panel/LibrariesButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import ViewSwitch from '@/components/ui/select/ViewSwitch.vue'
import type { AssetView } from '@/theme/assets/tile'

/** What narrows the components, where more come from, and how they are laid out. */
const query = defineModel<string>('query', { required: true })
const view = defineModel<AssetView>('view', { required: true })

const messages = usePanelMessages()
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
    <ViewSwitch
      v-model="view"
      data-test-id="assets-view-toggle"
      :label="messages.assetView"
      icon="size-3"
      :ui="{ root: 'w-16', item: 'px-1' }"
    />
  </div>
</template>
