<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'

import type { CodeViewerLanguage } from './CodeViewer.vue'
import { codeViewerHeight, loadCodeViewer } from './lazy'

/** A `CodeViewer` that brings CodeMirror with the first one shown, holding its place until then. */
const { code, language, label, original } = defineProps<{
  code: string
  language: CodeViewerLanguage
  label: string
  original?: string
}>()

const CodeViewer = defineAsyncComponent(loadCodeViewer)

/** A diff folds unchanged lines away, so only plain code has a height known in advance. */
const place = computed(() =>
  original === undefined ? { minHeight: `${codeViewerHeight(code)}px` } : undefined
)
</script>

<template>
  <div :style="place">
    <CodeViewer v-bind="{ code, language, label, original }" />
  </div>
</template>
