<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'

import { useI18n, useViewportKind } from '@kalka/vue'

import { activeTab } from '@/app/tabs'
import AppInput from '@/components/ui/input/AppInput.vue'
import { homeSearch } from '@/theme/home/start'

/** Filters the files on Home. It takes the keyboard when Home comes to the front. */
const query = defineModel<string>({ required: true })
const { files } = useI18n()
const { isMobile } = useViewportKind()
const field = useTemplateRef('field')

/** On a phone the keyboard would cover the files; someone moving along the tabs stays there. */
function mayTakeFocus(): boolean {
  if (isMobile.value || activeTab.value?.kind !== 'home') return false
  return !document.activeElement?.closest('[role="tablist"]')
}

watch(
  () => activeTab.value?.id,
  async (tabId, _previous, onCleanup) => {
    if (!mayTakeFocus()) return
    let left = false
    onCleanup(() => {
      left = true
    })
    const focused = document.activeElement
    await nextTick()
    // Whatever took the focus meanwhile, such as a dialog that just opened, keeps it.
    if (left || isMobile.value || activeTab.value?.id !== tabId) return
    if (document.activeElement === focused) field.value?.focus({ preventScroll: true })
  },
  { immediate: true, flush: 'post' }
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
