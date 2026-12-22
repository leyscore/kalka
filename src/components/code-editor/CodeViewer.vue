<script setup lang="ts">
import { css } from '@codemirror/lang-css'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { foldGutter } from '@codemirror/language'
import { unifiedMergeView } from '@codemirror/merge'
import { search, searchKeymap } from '@codemirror/search'
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView, highlightSpecialChars, keymap } from '@codemirror/view'
import { useTemplateRef, watch } from 'vue'

import { codeEditorTheme, codeViewerFillTheme, codeViewerTheme } from '@/theme/code/editor'

import { useCodeMirror } from './use-code-mirror'

export type CodeViewerLanguage = 'json' | 'design-jsx' | 'javascript' | 'css'

/** Code to read: highlighted, folding and searchable, alone or as what changed in it. */
const {
  code,
  language,
  label,
  original,
  fill = false
} = defineProps<{
  code: string
  language: CodeViewerLanguage
  label: string
  /** Shows `code` as a unified diff against this text. Read at mount. */
  original?: string
  /** Take the parent's height instead of the 16rem cap. Read at mount. */
  fill?: boolean
}>()

const script = () => javascript({ jsx: true, typescript: true })
const languages: Record<CodeViewerLanguage, () => Extension> = {
  json,
  css,
  javascript: script,
  'design-jsx': script
}

const reading: Extension = [
  EditorState.readOnly.of(true),
  // The content is already a tab stop; saying so lets checkers see the scroller is reachable.
  EditorView.contentAttributes.of({ tabindex: '0' }),
  EditorView.lineWrapping,
  highlightSpecialChars(),
  foldGutter(),
  search({ top: true }),
  keymap.of(searchKeymap)
]

const view = useCodeMirror(useTemplateRef('host'), {
  doc: () => code,
  label: () => label,
  // Earlier extensions win in CodeMirror, so the fill theme goes before the 16rem cap.
  theme: (dark) => [fill ? codeViewerFillTheme : [], codeEditorTheme(dark), codeViewerTheme],
  extensions:
    original === undefined
      ? reading
      : [reading, unifiedMergeView({ original, mergeControls: false, collapseUnchanged: {} })],
  live: [() => languages[language]()]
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
