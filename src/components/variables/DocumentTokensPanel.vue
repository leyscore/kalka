<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { copyTokens } from '@/app/editor/tokens/copy'
import { exportDesignTokenArchive } from '@/app/editor/tokens/design-tokens'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useTokenFiles } from '@/components/variables/import/useTokenFiles'
import TokensPanel from '@/components/variables/TokensPanel.vue'

/**
 * The variables panel of the open document, with its stylesheet going to the clipboard and its
 * tokens to and from files. The slot adds buttons at the end of its toolbar.
 */
const TokenImportDialog = defineAsyncComponent(
  () => import('@/components/variables/import/TokenImportDialog.vue')
)

const store = useEditorStore()
const { variables: messages } = useI18n()

function failed(reason: unknown) {
  const error = reason instanceof Error ? reason.message : String(reason)
  toast.error(notificationMessages.get().operationFailed({ error }))
}
const { bundle, shown, open } = useTokenFiles(failed)
</script>

<template>
  <TokensPanel
    @copy="copyTokens(store, $event)"
    @export="exportDesignTokenArchive(store).catch(failed)"
  >
    <template #actions>
      <IconButton
        :label="messages.importDesignTokens"
        data-test-id="variables-import-tokens"
        @click="open"
      >
        <icon-hugeicons-file-input class="size-3.5" />
      </IconButton>
      <slot />
    </template>
  </TokensPanel>
  <TokenImportDialog v-if="bundle" v-model:open="shown" :bundle="bundle" />
</template>
