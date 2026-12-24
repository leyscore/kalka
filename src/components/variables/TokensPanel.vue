<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed, useTemplateRef } from 'vue'

import type { TokenStylesheetFormat } from '@kalka/dom-css/export'

import { slotClasses } from '@/components/ui/styles'
import TokensBar from '@/components/variables/layout/TokensBar.vue'
import TokensCompactLayout from '@/components/variables/layout/TokensCompactLayout.vue'
import TokensStart from '@/components/variables/layout/TokensStart.vue'
import TokensWideLayout from '@/components/variables/layout/TokensWideLayout.vue'
import { createTokensPanel, provideTokensPanel } from '@/components/variables/useTokensPanel'
import theme, { TOKENS_COMPACT_BELOW, TOKENS_SIDEBAR_FROM } from '@/theme/tokens/panel'

/**
 * The document's variables, as a list to edit and the stylesheet they make. It arranges itself by
 * the width it is given, in a page, a dialog, or a phone, and keeps its state from one
 * arrangement to the next. The `actions` slot ends its toolbar.
 */
const { page = false, screens = false } = defineProps<{
  /** Over the whole editor, under a bar that leads back to the design. */
  page?: boolean
  /** Whether the document has screens to find its first variables in. */
  screens?: boolean
}>()
const emit = defineEmits<{
  copy: [format: TokenStylesheetFormat]
  export: []
  import: []
  fromScreens: []
  close: []
}>()

const classes = slotClasses(tv(theme)({ page }))

const { width } = useElementSize(useTemplateRef('root'))
/** Zero until it is measured, which says nothing about the room there is. */
const compact = computed(() => width.value > 0 && width.value < TOKENS_COMPACT_BELOW)

const sidebar = computed(() => width.value >= TOKENS_SIDEBAR_FROM)

const { collection } = provideTokensPanel(createTokensPanel(compact))
</script>

<template>
  <div ref="root" :class="classes.root" data-test-id="tokens-panel">
    <TokensBar v-if="page" :sidebar="sidebar" @close="emit('close')" />
    <div :class="classes.frame">
      <template v-if="!collection">
        <div v-if="$slots.actions" class="flex justify-end p-2"><slot name="actions" /></div>
        <TokensStart
          :screens="screens"
          @import="emit('import')"
          @from-screens="emit('fromScreens')"
        />
      </template>
      <TokensCompactLayout
        v-else-if="compact"
        :collection="collection"
        @copy="emit('copy', $event)"
        @export="emit('export')"
        @import="emit('import')"
      >
        <template #actions><slot name="actions" /></template>
      </TokensCompactLayout>
      <TokensWideLayout
        v-else
        :collection="collection"
        :sidebar="sidebar"
        :page="page"
        @copy="emit('copy', $event)"
        @export="emit('export')"
        @import="emit('import')"
        @close="emit('close')"
      >
        <template #actions><slot name="actions" /></template>
      </TokensWideLayout>
    </div>
  </div>
</template>
