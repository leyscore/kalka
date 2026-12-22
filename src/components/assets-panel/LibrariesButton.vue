<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import LibraryManagerDialog from '@/components/libraries/LibraryManagerDialog.vue'
import { useLibraryEntry } from '@/components/libraries/useLibraryEntry'
import AppButton from '@/components/ui/button/AppButton.vue'

/** Opens the library manager, on the updates when a used library has some, which it counts. */
const { panels } = useI18n()
const { open, initialSection, updateCount, openManager } = useLibraryEntry(
  useEditorStore(),
  useLibraryService()
)
</script>

<template>
  <AppButton
    shape="square"
    class="relative"
    :aria-label="updateCount ? panels.reviewLibraryUpdates : panels.manageLibraries"
    @click="openManager"
  >
    <icon-hugeicons-library class="size-3.5" />
    <span
      v-if="updateCount"
      class="absolute top-0.5 right-0.5 min-w-2.5 rounded-full bg-accent px-0.5 text-center text-[10px] leading-2.5 text-white"
    >
      {{ updateCount }}
    </span>
  </AppButton>
  <LibraryManagerDialog v-model="open" :initial-section="initialSection" />
</template>
