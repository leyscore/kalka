<script setup lang="ts">
import { useTemplateRef } from 'vue'

import { useI18n, useViewportKind } from '@kalka/vue'

import { useHomeFocus } from '@/components/home/useHomeFocus'
import AppInput from '@/components/ui/input/AppInput.vue'
import { homeSearch } from '@/theme/home/start'

/** Filters the files on Home. */
const { takesFocus = false } = defineProps<{
  /** Whether it takes the keyboard when Home comes to the front, where no request does. */
  takesFocus?: boolean
}>()
const query = defineModel<string>({ required: true })
const { files } = useI18n()
const { isMobile } = useViewportKind()
const field = useTemplateRef('field')

useHomeFocus(
  () => field.value?.focus({ preventScroll: true }),
  () => takesFocus
)
</script>

<template>
  <AppInput
    ref="field"
    v-model="query"
    name="file-search"
    type="search"
    autocomplete="off"
    :aria-label="files.searchFiles"
    :placeholder="files.searchFiles"
    :density="isMobile ? 'comfortable' : 'compact'"
    :ui="isMobile ? undefined : homeSearch"
  >
    <template #leading><icon-hugeicons-search-01 class="size-3.5" /></template>
  </AppInput>
</template>
