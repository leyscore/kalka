<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useLibraryService } from '@/app/libraries'
import type { LibraryManager } from '@/components/libraries/useLibraryManager'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import LibraryRow from './LibraryRow.vue'

/** The libraries of this computer or of the shared storage, to use in the document or not. */
const { manager } = defineProps<{ manager: LibraryManager }>()
const { panels } = useI18n()
const service = useLibraryService()
const { summaries } = service

const sources = computed(() => [
  { value: 'local', label: panels.value.localLibraries },
  { value: 'storage', label: panels.value.storageLibraries }
])
const isEmpty = computed(() => summaries.value.length === 0 && !manager.loading.value)
</script>

<template>
  <SegmentedControl
    class="mb-4"
    required
    :label="panels.browseLibraries"
    :options="sources"
    :model-value="service.catalogSource"
    @update:model-value="manager.setSource($event === 'storage' ? 'storage' : 'local')"
  />
  <LibraryRow
    v-for="library in summaries"
    :key="library.libraryId"
    :library="library"
    :enabled="manager.isEnabled(library.libraryId)"
    @toggle="manager.toggleLibrary"
    @prefer="manager.preferLibrary"
  />
  <AppPlaceholder v-if="isEmpty" :label="panels.noLibraries" size="compact" />
</template>
