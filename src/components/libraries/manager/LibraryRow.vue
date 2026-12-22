<script setup lang="ts">
import type { LibrarySummary } from '@kalka/core/library'
import { useI18n } from '@kalka/vue'

import { isBuiltinLibrary } from '@/app/libraries'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { libraryRow } from '@/theme/libraries'

/** A library the document can enable, or disable once it has. */
const { library, enabled } = defineProps<{ library: LibrarySummary; enabled: boolean }>()
const emit = defineEmits<{ toggle: [libraryId: string]; prefer: [libraryId: string] }>()
const { panels } = useI18n()
const ui = libraryRow()
</script>

<template>
  <div :class="ui.root()">
    <icon-hugeicons-library :class="ui.icon()" />
    <div :class="ui.text()">
      <p :class="ui.name()">{{ library.name }}</p>
      <p :class="ui.detail()">{{ panels.libraryAssetCount({ count: library.assetCount }) }}</p>
      <p
        v-if="isBuiltinLibrary(library.libraryId)"
        :class="ui.detail()"
        data-test-id="built-in-library"
      >
        {{ panels.builtInLibrary }}
      </p>
    </div>
    <IconButton
      v-if="enabled"
      :label="panels.preferLibrary"
      @click="emit('prefer', library.libraryId)"
    >
      <icon-hugeicons-star class="size-4" />
    </IconButton>
    <AppButton variant="outline" @click="emit('toggle', library.libraryId)">
      {{ enabled ? panels.disableLibrary : panels.enableLibrary }}
    </AppButton>
  </div>
</template>
