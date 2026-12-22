<script setup lang="ts">
import { unifiedMergeView } from '@codemirror/merge'
import { useTemplateRef, watch } from 'vue'

import { codeEditorTheme, codeViewerFillTheme, codeViewerTheme } from '@/theme/code/editor'

import { reading, VIEWER_LANGUAGES } from './setup'
import { isDark, named, useCodeMirror } from './use-code-mirror'

/** Code to read, or with `original` a diff from that text to this one. */
export interface CodeViewerProps {
  code: string
  label: string
  language: keyof typeof VIEWER_LANGUAGES
  /** Taken once, when the viewer mounts. */
  original?: string
}

const { code, label, language, original, fill } = defineProps<
  CodeViewerProps & {
    /** As tall as its parent rather than 16rem at most. Taken once, too. */
    fill?: boolean
  }
>()

const diff = () =>
  original === undefined
    ? []
    : unifiedMergeView({ original, mergeControls: false, collapseUnchanged: {} })

const view = useCodeMirror(useTemplateRef('host'), {
  text: () => code,
  // CodeMirror takes the first of two rules, so what fills goes before the height cap.
  extensions: [reading, diff(), fill ? codeViewerFillTheme : []],
  live: [
    () => named(label),
    () => [codeEditorTheme(isDark()), codeViewerTheme],
    () => VIEWER_LANGUAGES[language]()
  ]
})

watch(
  () => code,
  (next) => {
    const editor = view.value
    const shown = editor?.state.doc.toString()
    if (!editor || shown === undefined || shown === next) return
    // Streamed code only grows: adding what is new keeps the folds and the scroll.
    const from = next.startsWith(shown) ? shown.length : 0
    editor.dispatch({ changes: { from, to: shown.length, insert: next.slice(from) } })
  }
)
</script>

<template>
  <div
    ref="host"
    data-slot="code-viewer"
    :data-fill="fill || undefined"
    class="max-h-64 overflow-hidden rounded-lg border border-hairline data-[fill]:max-h-none [&_.cm-scroller]:scrollbar-thin"
  />
</template>
