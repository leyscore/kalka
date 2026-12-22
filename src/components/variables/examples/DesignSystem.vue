<script setup lang="ts">
import { shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor } from '@kalka/core/editor'
import { provideEditor } from '@kalka/vue'

import { designSystemGraph } from '@/components/variables/examples/design-system'
import TokensPanel from '@/components/variables/TokensPanel.vue'

/** The panel in a frame `width` pixels wide, or as wide as the window allows. */
const { width = 1040 } = defineProps<{ width?: number }>()

const graph = designSystemGraph()
const [page] = graph.getPages()
/** Reactive as in the app, or no edit would show. */
const state = shallowReactive(createDefaultEditorState(page.id))
provideEditor(createEditor({ graph, state }))
</script>

<template>
  <div
    class="flex h-[640px] w-[min(var(--frame-width),calc(100vw-4rem))] flex-col overflow-hidden rounded-lg border border-border bg-panel max-md:h-dvh max-md:w-full max-md:rounded-none max-md:border-0"
    :style="{ '--frame-width': `${width}px` }"
  >
    <TokensPanel />
  </div>
</template>
