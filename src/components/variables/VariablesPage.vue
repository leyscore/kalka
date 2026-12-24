<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { nextTick, useTemplateRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useDocumentShortcuts } from '@/app/shell/keyboard/document'
import { hasOpenLayer, isEditing } from '@/app/shell/keyboard/focus'
import DocumentTokensPanel from '@/components/variables/DocumentTokensPanel.vue'

/**
 * The variables over the whole desktop editor. The panels and the canvas stay as they are under
 * the page, for when it is closed or the rail opens something else.
 */
const { open } = defineProps<{ open: boolean }>()

const { state } = useEditorStore()
const { variables: messages } = useI18n()
const page = useTemplateRef('page')
const undoOrRedo = useDocumentShortcuts()

function close() {
  state.variablesOpen = false
}

// The page takes the keyboard as it opens, or keys would go on to the canvas it covers. The next
// tick is when it is no longer hidden, and can.
watch(
  () => open && page.value,
  (shown) => {
    if (shown) void nextTick(() => shown.focus({ preventScroll: true }))
  }
)

/** Deleting the row that had the focus leaves it on the body, whose keys are then the page's too. */
function isOurs({ target }: KeyboardEvent) {
  return target === document.body || (target instanceof Node && page.value?.contains(target))
}

useEventListener(document, 'keydown', (event) => {
  if (!open || !isOurs(event)) return
  undoOrRedo(event)
  // A menu or a popover closes on Escape first, and a field gives up its edit.
  if (event.key !== 'Escape' || event.defaultPrevented) return
  if (isEditing(event) || hasOpenLayer()) return
  event.preventDefault()
  close()
})
</script>

<template>
  <section
    ref="page"
    tabindex="-1"
    class="flex min-h-0 min-w-0 flex-col overflow-hidden bg-canvas outline-none"
    :aria-label="messages.localVariables"
    data-test-id="variables-page"
  >
    <DocumentTokensPanel page @close="close" />
  </section>
</template>
