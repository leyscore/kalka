<script setup lang="ts">
import { DialogTitle } from 'reka-ui'
import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useDocumentShortcuts } from '@/app/shell/keyboard/document'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialogClose, AppDialogRoot } from '@/components/ui/dialog'
import DocumentTokensPanel from '@/components/variables/DocumentTokensPanel.vue'

/** The variables where the editor has no room for a page of them: a dialog over the canvas. */
const { state } = useEditorStore()
const { variables: messages, common } = useI18n()
const undoOrRedo = useDocumentShortcuts()

const open = computed({
  get: () => state.variablesOpen,
  set: (shown) => {
    state.variablesOpen = shown
  }
})
/** Most of the window, for a large design system. Remembered until the app is closed. */
const expanded = ref(false)
</script>

<template>
  <AppDialogRoot
    v-model:open="open"
    :size="expanded ? 'screen' : 'xl'"
    :height="expanded ? 'screen' : 'full'"
    :aria-describedby="undefined"
    data-test-id="variables-dialog"
    @keydown="undoOrRedo"
  >
    <DialogTitle class="sr-only">{{ messages.localVariables }}</DialogTitle>
    <DocumentTokensPanel>
      <IconButton
        :label="expanded ? messages.collapse : messages.expand"
        data-test-id="variables-expand"
        @click="expanded = !expanded"
      >
        <icon-hugeicons-minimize-02 v-if="expanded" class="size-3.5" />
        <icon-hugeicons-maximize-02 v-else class="size-3.5" />
      </IconButton>
      <AppDialogClose :ariaLabel="common.close" />
    </DocumentTokensPanel>
  </AppDialogRoot>
</template>
