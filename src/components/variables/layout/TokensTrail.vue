<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { useSettingsTrail } from '@/app/settings/trail'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** Back and forth between the collections opened. */
const { settings } = useI18n()
const { collections, collectionId } = useTokensPanel()

const { canGoBack, canGoForward, goBack, goForward } = useSettingsTrail(collectionId, (id) => {
  // A collection deleted since is no longer a place to go.
  if (collections.value.some((collection) => collection.id === id)) collectionId.value = id
})
</script>

<template>
  <IconButton :label="settings.previousPage" :disabled="!canGoBack" @click="goBack">
    <icon-hugeicons-arrow-left-01 class="size-4" />
  </IconButton>
  <IconButton :label="settings.nextPage" :disabled="!canGoForward" @click="goForward">
    <icon-hugeicons-arrow-right-01 class="size-4" />
  </IconButton>
</template>
