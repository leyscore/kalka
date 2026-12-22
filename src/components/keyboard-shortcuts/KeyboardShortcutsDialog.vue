<script setup lang="ts">
import { useTemplateRef } from 'vue'

import { useShortcutsMessages } from '@kalka/vue'

import { shortcutsHelpOpen } from '@/app/shell/keyboard/help'
import AppDialog from '@/components/ui/dialog/AppDialog.vue'

import ShortcutList from './ShortcutList.vue'

// Figma's Keyboard shortcuts panel: the list over the document, a key away.
const messages = useShortcutsMessages()
const list = useTemplateRef('list')

/** The dialog opens on its filter, so typing narrows the list at once. */
function focusFilter(event: Event) {
  if (!list.value) return
  event.preventDefault()
  list.value.focusFilter()
}
</script>

<template>
  <AppDialog
    v-model:open="shortcutsHelpOpen"
    :heading="messages.title"
    :description="messages.description"
    size="xl"
    height="tall"
    data-test-id="keyboard-shortcuts"
    @open-auto-focus="focusFilter"
  >
    <ShortcutList ref="list" />
  </AppDialog>
</template>
