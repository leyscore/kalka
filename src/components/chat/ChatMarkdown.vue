<script setup lang="ts">
import { markdownRenderKey, type MarkdownSurface } from '@/app/shell/markdown/state'
import { MarkdownContent } from '@/components/markdown/lazy'

/** Markdown at the chat's density. A change of mode or surface renders it afresh. */
const { mode = 'static', surface = 'message' } = defineProps<{
  content: string
  mode?: 'static' | 'streaming'
  surface?: MarkdownSurface
}>()
</script>

<template>
  <MarkdownContent
    :key="markdownRenderKey({ mode, surface })"
    data-slot="chat-markdown"
    density="compact"
    highlight-code
    :content="content"
    :mode="mode"
  />
</template>
