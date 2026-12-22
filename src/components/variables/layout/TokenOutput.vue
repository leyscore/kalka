<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'
import CSSIcon from '~icons/hugeicons/braces'
import ArchiveIcon from '~icons/hugeicons/file-archive'
import TailwindIcon from '~icons/hugeicons/wind'

import type { TokenStylesheetFormat } from '@kalka/dom-css/export'
import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n, useSceneComputed } from '@kalka/vue'

import CodeViewer from '@/components/code-editor/CodeViewer.vue'
import { useSlotClasses } from '@/components/ui/styles'
import TokenActionsMenu, {
  type TokenAction
} from '@/components/variables/menu/TokenActionsMenu.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import type { InspectorLayout } from '@/theme/tokens/inspector'
import theme from '@/theme/tokens/panel'

/**
 * The stylesheet a collection's tokens make, as plain CSS. Tailwind's `@theme` would repeat the
 * same declarations, so it is only offered where the stylesheet is copied.
 */
const { collection, layout = 'side' } = defineProps<{
  collection: VariableCollection
  layout?: InspectorLayout
}>()
const emit = defineEmits<{ copy: [format: TokenStylesheetFormat]; export: [] }>()

const { variables: messages } = useI18n()
const { editor } = useTokensPanel()
const classes = useSlotClasses(
  () => tv(theme)({ layout }),
  () => undefined
)

const actions = computed<TokenAction[]>(() => [
  {
    id: 'copy-css',
    label: messages.value.copyAsCSS,
    icon: CSSIcon,
    run: () => emit('copy', 'css')
  },
  {
    id: 'copy-tailwind',
    label: messages.value.copyAsTailwindTheme,
    icon: TailwindIcon,
    run: () => emit('copy', 'tailwind')
  },
  {
    id: 'export-tokens',
    label: messages.value.exportDesignTokens,
    icon: ArchiveIcon,
    apart: true,
    run: () => emit('export')
  }
])

/** A new set at every change of the document, since a value of a token may have changed. */
const members = useSceneComputed(
  () => new Set(editor.getVariablesForCollection(collection.id).map(({ id }) => id))
)
const stylesheet = computedAsync(async () => {
  const included = members.value
  const { tokenStylesheet } = await import('@kalka/dom-css/export')
  const { css } = await tokenStylesheet(editor.graph, {
    format: 'css',
    include: ({ id }) => included.has(id)
  })
  return css
}, '')
</script>

<template>
  <section :class="classes.stylesheet" data-test-id="token-output">
    <div :class="classes.stylesheetBar">
      <span v-if="layout === 'side'" :class="classes.stylesheetName">{{
        messages.stylesheet
      }}</span>
      <span class="flex-1" />
      <TokenActionsMenu
        width="w-60"
        :label="messages.copyStylesheet"
        :actions="actions"
        data-test-id="variables-copy-stylesheet"
      >
        <icon-hugeicons-copy class="size-3.5" />
      </TokenActionsMenu>
    </div>
    <CodeViewer
      class="min-h-0 flex-1"
      language="css"
      :label="messages.stylesheet"
      :code="stylesheet"
      :fill="layout === 'full'"
    />
  </section>
</template>
