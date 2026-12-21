<script setup lang="ts">
import { Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useTemplateRef, watch } from 'vue'

import { DESIGN_JSX_ELEMENTS, type DesignJSXElement } from '@kalka/design-jsx'
import { useI18n } from '@kalka/vue'

import type { LayerIssue } from '@/app/code/layers/issues'
import type { LayerLinkSource } from '@/app/code/layers/links'
import type { CodeSource } from '@/app/code/source'
import { codeEditorTheme } from '@/theme/code/editor'

import type { LayerSnippet } from './layers/draft'
import { layerDiagnostics, setLayerIssues } from './layers/issues'
import { layerLinks as linkLayers, setLayerLinks } from './layers/links'
import { fromLayers, layerPatch } from './layers/patch'
import type { StaleCode } from './layers/stale'
import { editable, editing, languageOf } from './setup'
import { changeTo } from './text-change'
import { useCodeMirror } from './use-code-mirror'

/** The Code tab's editor: code whose elements know their layers on the canvas. */
const {
  modelValue,
  language = 'design-jsx',
  readOnly = false,
  label = 'Code',
  layerLinks = null,
  layerIssues = [],
  autofocus = false,
  describeLayer,
  layerSnippet
} = defineProps<{
  modelValue: string
  language?: CodeSource
  readOnly?: boolean
  label?: string
  /** How elements in the code map to canvas layers; `null` when they do not. */
  layerLinks?: LayerLinkSource | null
  /** Design issues to underline on the code of their layers. */
  layerIssues?: readonly LayerIssue[]
  /** Places the caret at the end of the code once the editor mounts. */
  autofocus?: boolean
  /** Describes a linked layer as Design JSX, which enables patching the code from the canvas. */
  describeLayer?: (nodeId: string) => DesignJSXElement | null
  /** Design JSX for a layer added on the canvas, with the layer of each element. */
  layerSnippet?: LayerSnippet
}>()
const emit = defineEmits<{
  /** Text changed: typed by the person, or patched from the canvas (`layers`). */
  'update:modelValue': [value: string, origin: 'user' | 'layers']
  /** The layers of the element around the cursor, or `null` when there is none or focus left. */
  activeLayers: [nodeIds: readonly string[] | null]
}>()

const { code } = useI18n()
const runtimeTypes = new Map(
  DESIGN_JSX_ELEMENTS.map(({ name, runtimeType }) => [name, runtimeType])
)

function explainStale(stale: StaleCode): string {
  if (stale.kind === 'order') return code.value.canvasChangedOrder
  return code.value.canvasChangedExpression({ value: stale.value })
}

/** The model's own text being shown, which is no news to its owner. */
let showingModel = false

const view = useCodeMirror(useTemplateRef('host'), {
  doc: () => modelValue,
  label: () => label,
  theme: codeEditorTheme,
  extensions: [
    editing,
    linkLayers({
      typeOf: (tagName) => runtimeTypes.get(tagName),
      onActive: (layerIds) => emit('activeLayers', layerIds),
      describe: (layerId) => describeLayer?.(layerId) ?? null,
      staleMessage: explainStale
    }),
    layerDiagnostics(),
    EditorView.updateListener.of(({ docChanged, state, transactions }) => {
      if (!docChanged || showingModel) return
      const patched = transactions.some((transaction) => transaction.annotation(fromLayers))
      emit('update:modelValue', state.doc.toString(), patched ? 'layers' : 'user')
    })
  ],
  live: [() => languageOf(language), () => editable(readOnly)]
})

const linksEffect = () => setLayerLinks.of(layerLinks)
const issuesEffect = () => setLayerIssues.of(layerIssues)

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
  () => layerLinks,
  () => view.value?.dispatch({ effects: linksEffect() })
)
watch(
  () => layerIssues,
  () => view.value?.dispatch({ effects: issuesEffect() })
)

/**
 * Brings canvas changes to linked layers into the code as small edits, keeping everything else
 * as written. Returns whether the code changed.
 */
function patchFromLayers(): boolean {
  const editor = view.value
  if (!editor || !layerSnippet) return false
  const { doc } = editor.state
  const annotations = [fromLayers.of(true), Transaction.addToHistory.of(false)]
  let patch = layerPatch(editor.state, layerSnippet)
  while (patch) {
    editor.dispatch({ ...patch, annotations })
    patch = layerPatch(editor.state, layerSnippet)
  }
  return editor.state.doc !== doc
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
