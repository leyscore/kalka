<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

import { useAIMessages } from '@kalka/vue'

import {
  canvasPromptDraft,
  closeCanvasPrompt,
  keepCanvasPromptDraft,
  sendCanvasPrompt
} from '@/app/ai/chat/prompt-bar'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import ChatInput from '@/components/chat/ChatInput.vue'
import { promptBarTheme } from '@/theme/chat/prompt-bar'

/**
 * The chat's field in the toolbar's place, over the full-screen canvas: the same images, model,
 * versions and dictation, without opening the conversation. A click elsewhere or Escape gives the
 * tools back and keeps what was typed for the next time.
 */
const store = useEditorStore()
const t = useAIMessages()
const ui = promptBarTheme()
const root = useTemplateRef<HTMLElement>('root')
const field = useTemplateRef<{
  focus: () => void
  draft: () => string
  restoreDraft: (message: ChatSubmission) => void
}>('field')

onMounted(() => {
  const draft = canvasPromptDraft(store)
  if (draft)
    field.value?.restoreDraft({ displayText: draft, modelText: draft, images: [], nodes: [] })
  field.value?.focus()
})
onBeforeUnmount(() => keepCanvasPromptDraft(store, field.value?.draft() ?? ''))

/** Menus and dialogs the field opens live outside it, and are still part of it. */
const OWN_LAYERS = '[data-reka-popper-content-wrapper], [role="dialog"], [role="menu"]'
useEventListener(
  document,
  'pointerdown',
  ({ target }) => {
    if (!(target instanceof Element)) return
    if (!root.value?.contains(target) && !target.closest(OWN_LAYERS)) closeCanvasPrompt()
  },
  { capture: true }
)

function leave(event: KeyboardEvent) {
  if (event.defaultPrevented) return
  event.stopPropagation()
  closeCanvasPrompt()
}
</script>

<template>
  <div
    ref="root"
    :class="ui.canvas()"
    data-canvas-obstacle
    data-slot="canvas-prompt"
    @keydown.esc="leave"
    @wheel.stop
  >
    <ChatInput
      ref="field"
      status="ready"
      versions
      :placeholder="t.canvasPromptPlaceholder"
      @error="toast.error"
      @submit="sendCanvasPrompt"
    />
  </div>
</template>
