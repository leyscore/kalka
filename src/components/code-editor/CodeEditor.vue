<script setup lang="ts">
import { Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useTemplateRef, watch } from 'vue'

import { DESIGN_JSX_ELEMENTS } from '@kalka/design-jsx'
import { useI18n } from '@kalka/vue'

import type { CodeLayers } from '@/app/code/layers/links'
import type { CodeSource } from '@/app/code/source'
import { codeEditorTheme } from '@/theme/code/editor'

import { layerDiagnostics, setLayerIssues } from './layers/issues'
import { layerLinks as linkLayers, setLayerLinks } from './layers/links'
import { fromLayers, layerPatch } from './layers/patch'
import { editable, editing, languageOf } from './setup'
import { changeTo } from './text-change'
import { isDark, named, useCodeMirror } from './use-code-mirror'

const {
  modelValue,
  layers,
  language = 'design-jsx',
  label = 'Code',
  readOnly = false,
  autofocus = false
} = defineProps<{
  modelValue: string
  /** The canvas layers behind the code, for code that was made from some. */
  layers?: CodeLayers
  language?: CodeSource
  label?: string
  readOnly?: boolean
  /** Starts with the caret after the last character. */
  autofocus?: boolean
}>()
const emit = defineEmits<{
  /** The new text, and whether a person typed it or `patchFromLayers` wrote it. */
  'update:modelValue': [text: string, origin: 'user' | 'layers']
  /** The cursor went to an element of these layers, or out of all of them. */
  activeLayers: [layerIds: readonly string[] | null]
}>()

const { code: messages } = useI18n()

/** The model's own text being shown, which is no news to its owner. */
let showingModel = false

const linking = linkLayers({
  typeOf: (tag) => DESIGN_JSX_ELEMENTS.find(({ name }) => name === tag)?.runtimeType,
  onActive: (layerIds) => emit('activeLayers', layerIds),
  sync: () => layers?.sync,
  staleMessage: (stale) =>
    stale.kind === 'order'
      ? messages.value.canvasChangedOrder
      : messages.value.canvasChangedExpression({ value: stale.value })
})
const reportChanges = EditorView.updateListener.of(({ docChanged, state, transactions }) => {
  if (!docChanged || showingModel) return
  const patched = transactions.some((transaction) => transaction.annotation(fromLayers))
  emit('update:modelValue', state.doc.toString(), patched ? 'layers' : 'user')
})

const view = useCodeMirror(useTemplateRef('host'), {
  text: () => modelValue,
  extensions: [editing, linking, layerDiagnostics(), reportChanges],
  live: [
    () => named(label),
    () => codeEditorTheme(isDark()),
    () => languageOf(language),
    () => editable(readOnly)
  ]
})

const linksEffect = () => setLayerLinks.of(layers?.links ?? null)
const issuesEffect = () => setLayerIssues.of(layers?.issues ?? [])

// The view exists once mounted; it then takes the links, issues and focus it was given.
watch(
  view,
  (editor) => {
    if (!editor) return
    editor.dispatch({ effects: [linksEffect(), issuesEffect()] })
    if (!autofocus) return
    editor.focus()
    editor.dispatch({ selection: { anchor: editor.state.doc.length } })
  },
  { once: true }
)

watch(
  () => modelValue,
  (value) => {
    const changes = view.value && changeTo(view.value.state.doc, value)
    if (!changes) return
    showingModel = true
    try {
      view.value?.dispatch({ changes, annotations: Transaction.addToHistory.of(false) })
    } finally {
      showingModel = false
    }
    // Links and issues describe the text they came with, so they are read again in the new one.
    view.value?.dispatch({ effects: [linksEffect(), issuesEffect()] })
  }
)
// Links name lines of the text they came with. Patches move those lines, so the same links are
// never applied twice: only new ones are.
watch(
  () => layers?.links,
  () => view.value?.dispatch({ effects: linksEffect() })
)
watch(
  () => layers?.issues,
  () => view.value?.dispatch({ effects: issuesEffect() })
)

/** Writes what the canvas changed into the code, by the smallest edits that do. */
function patchFromLayers() {
  const annotations = [fromLayers.of(true), Transaction.addToHistory.of(false)]
  let patch = view.value && layerPatch(view.value.state)
  while (patch) {
    view.value?.dispatch({ ...patch, annotations })
    patch = view.value && layerPatch(view.value.state)
  }
}

defineExpose({ patchFromLayers })
</script>

<template>
  <div
    ref="host"
    data-slot="code-editor"
    class="min-h-0 flex-1 overflow-hidden text-xs [&_.cm-scroller]:scrollbar-thin"
  />
</template>
