<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import { computed, nextTick, useTemplateRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { dismissStartPrompt, sendStartPrompt, startPromptOffered } from '@/app/ai/chat/prompt-bar'
import { queuedChatPrompt } from '@/app/ai/chat/queued-prompt'
import { useEditorStore } from '@/app/editor/active-store'
import { tourStop } from '@/app/onboarding/tour'
import { presenceOf } from '@/app/presence/registry'
import { aiHidden } from '@/app/settings/preferences/store'
import { isCanvasPaste, pasteOnCanvas } from '@/app/shell/keyboard/clipboard'
import { promptBarTheme } from '@/theme/chat/prompt-bar'

import type { PromptBarHandle } from './handle'
import PromptBar from './PromptBar.vue'

/**
 * A design started from scratch opens on a question instead of a blank screen: one sentence
 * starts it, with the agent's conversation opening to make it. Choosing the empty canvas or Escape
 * puts it away for this document; it never shows over a document that has layers, while an agent
 * is at work, or when AI is turned off. It waits for the first-run tour to end, whose card sits
 * where its buttons are.
 */
const store = useEditorStore()
const { ai } = useI18n()
const ui = promptBarTheme()
const bar = useTemplateRef<PromptBarHandle>('bar')

const empty = computed(() => {
  void store.state.sceneVersion
  const root = store.graph.getNode(store.graph.rootId)
  return (root?.childIds ?? []).every(
    (pageId) => (store.graph.getNode(pageId)?.childIds.length ?? 0) === 0
  )
})
const wanted = computed(
  () =>
    empty.value &&
    !aiHidden.value &&
    startPromptOffered(store) &&
    !store.state.preparation &&
    queuedChatPrompt().value?.store !== store &&
    presenceOf(store).agents.value.length === 0 &&
    !tourStop.value
)
// Once the page has a layer the document has started: the field does not come back on undo.
watch(empty, (now) => {
  if (!now) dismissStartPrompt(store)
})
// A document that fills itself as it opens, such as the sample, never flashes the field.
const shown = refDebounced(wanted, 350)
const visible = computed(() => shown.value && wanted.value)

watch(
  visible,
  async (now) => {
    if (!now) return
    await nextTick()
    // Ready to type, unless the person has already moved on to something else, such as a tab.
    const focused = document.activeElement
    if (!focused || focused === document.body) bar.value?.focus()
  },
  { immediate: true }
)

/**
 * The field took the keyboard by itself, so layers pasted in a new file still go to the canvas, as
 * long as nothing typed would be lost with the field.
 */
function onPaste(event: ClipboardEvent) {
  if (!bar.value?.draft() && isCanvasPaste(event)) pasteOnCanvas(store, event)
}
</script>

<template>
  <div v-if="visible" :class="ui.start()" data-slot="new-document-prompt" @paste.capture="onPaste">
    <h2 :class="ui.startTitle()">{{ ai.startPromptTitle }}</h2>
    <div :class="ui.startBar()">
      <PromptBar
        ref="bar"
        large
        :placeholder="ai.startPromptPlaceholder"
        :label="ai.startPromptTitle"
        @submit="sendStartPrompt(store, $event)"
        @cancel="dismissStartPrompt(store)"
      />
    </div>
    <button
      type="button"
      :class="ui.startBlank()"
      data-slot="new-document-prompt-blank"
      @click="dismissStartPrompt(store)"
    >
      {{ ai.startPromptBlank }}
    </button>
  </div>
</template>
