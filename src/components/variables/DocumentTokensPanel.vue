<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

import { useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { designSystemRoots, makeDesignSystem } from '@/app/editor/design-system'
import { copyTokens } from '@/app/editor/tokens/copy'
import { exportDesignTokenArchive } from '@/app/editor/tokens/design-tokens'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { useTokenFiles } from '@/components/variables/import/useTokenFiles'
import TokensPanel from '@/components/variables/TokensPanel.vue'

/**
 * The variables panel of the open document, with its stylesheet going to the clipboard and its
 * tokens to and from files. The slot adds buttons at the end of its toolbar.
 */
const { page = false } = defineProps<{ page?: boolean }>()
const emit = defineEmits<{ close: [] }>()
defineSlots<{ default?: () => unknown }>()

const TokenImportDialog = defineAsyncComponent(
  () => import('@/components/variables/import/TokenImportDialog.vue')
)

const store = useEditorStore()
const screens = useSceneComputed(() => designSystemRoots(store).length > 0)

function failed(reason: unknown) {
  const error = reason instanceof Error ? reason.message : String(reason)
  toast.error(notificationMessages.get().operationFailed({ error }))
}
const { bundle, shown, open } = useTokenFiles(failed)
</script>

<template>
  <TokensPanel
    :page="page"
    :screens="screens"
    @copy="copyTokens(store, $event)"
    @export="exportDesignTokenArchive(store).catch(failed)"
    @import="open"
    @from-screens="makeDesignSystem(store).catch(failed)"
    @close="emit('close')"
  >
    <template v-if="$slots.default" #actions><slot /></template>
  </TokensPanel>
  <TokenImportDialog v-if="bundle" v-model:open="shown" :bundle="bundle" />
</template>
