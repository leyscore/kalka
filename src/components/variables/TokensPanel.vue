<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed, useTemplateRef } from 'vue'

import type { TokenStylesheetFormat } from '@kalka/dom-css/export'
import { useI18n } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import { slotClasses } from '@/components/ui/styles'
import TokensCompactLayout from '@/components/variables/layout/TokensCompactLayout.vue'
import TokensWideLayout from '@/components/variables/layout/TokensWideLayout.vue'
import { createTokensPanel, provideTokensPanel } from '@/components/variables/useTokensPanel'
import theme, { TOKENS_COMPACT_BELOW, TOKENS_SIDEBAR_FROM } from '@/theme/tokens/panel'

/**
 * The document's variables, as a list to edit and the stylesheet they make. It arranges itself by
 * the width it is given, in a page, a dialog, or a phone, and keeps its state from one
 * arrangement to the next. The `actions` slot ends its toolbar.
 */
const emit = defineEmits<{ copy: [format: TokenStylesheetFormat]; export: [] }>()

const { variables: messages } = useI18n()
const classes = slotClasses(tv(theme)())

const { width } = useElementSize(useTemplateRef('root'))
/** Zero until it is measured, which says nothing about the room there is. */
const compact = computed(() => width.value > 0 && width.value < TOKENS_COMPACT_BELOW)

const { collection, addCollection } = provideTokensPanel(createTokensPanel(compact))
</script>

<template>
  <div ref="root" :class="classes.root" data-test-id="tokens-panel">
    <template v-if="!collection">
      <div :class="classes.toolbar">
        <span class="flex-1" />
        <slot name="actions" />
      </div>
      <AppPlaceholder :label="messages.noVariableCollections">
        <template #icon><icon-hugeicons-folder-01 class="size-5" /></template>
        <template #action>
          <AppButton
            variant="soft"
            data-test-id="variables-create-collection"
            @click="addCollection()"
          >
            {{ messages.createCollection }}
          </AppButton>
        </template>
      </AppPlaceholder>
    </template>
    <TokensCompactLayout
      v-else-if="compact"
      :collection="collection"
      @copy="emit('copy', $event)"
      @export="emit('export')"
    >
      <template #actions><slot name="actions" /></template>
    </TokensCompactLayout>
    <TokensWideLayout
      v-else
      :collection="collection"
      :sidebar="width >= TOKENS_SIDEBAR_FROM"
      @copy="emit('copy', $event)"
      @export="emit('export')"
    >
      <template #actions><slot name="actions" /></template>
    </TokensWideLayout>
  </div>
</template>
