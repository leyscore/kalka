<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import type { LibraryAssetUpdateGroup } from '@/app/libraries/updates'
import AppButton from '@/components/ui/button/AppButton.vue'
import { libraryRow } from '@/theme/libraries'

/** An asset with a newer version: its name opens the comparison, the button updates at once. */
const { group, disabled } = defineProps<{ group: LibraryAssetUpdateGroup; disabled: boolean }>()
const emit = defineEmits<{
  review: [group: LibraryAssetUpdateGroup]
  update: [group: LibraryAssetUpdateGroup]
}>()
const { panels } = useI18n()
const ui = libraryRow()
</script>

<template>
  <div :class="ui.root()">
    <icon-hugeicons-component :class="ui.icon()" />
    <button type="button" :class="ui.text({ class: 'text-left' })" @click="emit('review', group)">
      <p :class="ui.name()">{{ group.name }}</p>
      <p :class="ui.detail()" data-test-id="library-update-instance-count">
        {{ panels.libraryInstanceCount({ count: group.instanceIds.length }) }}
      </p>
    </button>
    <AppButton variant="outline" :disabled="disabled" @click="emit('update', group)">
      {{ panels.updateLibraryAsset }}
    </AppButton>
  </div>
</template>
