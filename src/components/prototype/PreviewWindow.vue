<script setup lang="ts">
import { watch } from 'vue'

import { PrototypePresenter, provideEditor } from '@kalka/vue'

import { closePreviewWindow, type PreviewWindow } from '@/app/prototype/preview-window'
import { getTabForStore } from '@/app/tabs'

/**
 * The prototype presented in a window of its own: the presenter, drawn into that window, reads the
 * document that opened it, whichever tab is in front, and follows its edits. Closing the
 * document's tab closes the window.
 */
const { open } = defineProps<{ open: PreviewWindow }>()
provideEditor(open.store)

watch(
  () => getTabForStore(open.store),
  (tab) => {
    if (!tab) closePreviewWindow()
  }
)
</script>

<template>
  <Teleport :to="open.mount">
    <PrototypePresenter
      data-test-id="preview-window-presenter"
      :page-id="open.pageId"
      :start-id="open.startId"
      :revision="open.revision"
      :view="open.view"
    />
  </Teleport>
</template>
