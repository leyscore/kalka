<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { openLibraryReview } from '@/app/libraries'
import type { LibraryAssetUpdateGroup } from '@/app/libraries/updates'
import type { LibraryManager } from '@/components/libraries/useLibraryManager'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

import LibraryUpdateRow from './LibraryUpdateRow.vue'

/** The assets in the document that have a newer version, to compare or to take at once. */
const { manager } = defineProps<{ manager: LibraryManager }>()
const { applying, updates } = manager
const { panels } = useI18n()

function review({ libraryId, assetKey, instanceIds }: LibraryAssetUpdateGroup) {
  const [initialInstanceId] = instanceIds
  if (initialInstanceId) openLibraryReview({ libraryId, assetKey, instanceIds, initialInstanceId })
}
</script>

<template>
  <h3 class="mb-3 text-md font-semibold text-surface">{{ panels.libraryUpdates }}</h3>
  <LibraryUpdateRow
    v-for="group in updates"
    :key="`${group.libraryId}:${group.assetKey}`"
    :group="group"
    :disabled="applying"
    @review="review"
    @update="manager.updateAsset"
  />
  <AppPlaceholder v-if="updates.length === 0" :label="panels.noLibraryUpdates" size="compact" />
</template>
