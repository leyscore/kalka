<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import {
  displayedToolOutput,
  toolDisplayName,
  toolErrorText,
  toolHasInput,
  toolImage,
  toolNodeIds,
  toolSource,
  toolSummary,
  type ToolCallPart
} from '@/app/ai/chat/tool-calls/display'
import { toolCallState } from '@/app/ai/chat/tool-calls/state'
import { readToolChange } from '@/app/ai/tools/changes/store'
import ToolChangeView from '@/components/chat/tool/ToolChangeView.vue'
import ToolNodeChips from '@/components/chat/tool/ToolNodeChips.vue'
import CodeViewer from '@/components/code-editor/LazyCodeViewer.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatToolTheme } from '@/theme/chat/tool'

/** An opened tool call: why it failed, the layers it touched, and what went in and came out. */
const { part } = defineProps<{ part: ToolCallPart }>()
/** The view the person picked, which the call remembers while it is closed. */
const picked = defineModel<string>('view', { default: '' })

const t = useAIMessages()
const classes = slotClasses(chatToolTheme())

const failure = computed(() => toolErrorText(part))
const layers = computed(() => (toolCallState(part) === 'pending' ? [] : toolNodeIds(part)))
const change = computed(() => readToolChange(part.toolCallId))
// Error results such as `diff_apply`'s mismatch report stay inspectable next to the alert.
const output = computed(() => displayedToolOutput(part))

/** What there is to look at. The first listed in `PREFERRED` shows until the person picks one. */
const views = computed(() => {
  const available = []
  if (change.value) available.push({ value: 'changes', label: t.value.toolChanges })
  if (toolHasInput(part)) available.push({ value: 'input', label: t.value.toolInput })
  if (output.value !== undefined) available.push({ value: 'output', label: t.value.toolOutput })
  return available
})
const PREFERRED = ['changes', 'output', 'input']
const view = computed({
  get: () =>
    [picked.value, ...PREFERRED].find((name) => views.value.some(({ value }) => value === name)) ??
    '',
  set: (name) => (picked.value = name)
})

/** The input or the output as code: the source a call writes, or its data as JSON. */
const code = computed(() => {
  if (view.value === 'input') {
    return { ...(toolSource(part) ?? asJSON(part.input)), label: t.value.toolInput }
  }
  if (view.value === 'output') return { ...asJSON(output.value), label: t.value.toolOutput }
  return null
})
const picture = computed(() => (view.value === 'output' ? toolImage(part) : null))

function asJSON(value: unknown) {
  return { code: JSON.stringify(value, null, 2) ?? '', language: 'json' as const }
}
</script>

<template>
  <div :class="classes.body">
    <AppAlert v-if="failure" tone="error" :heading="t.toolError" :description="failure" />
    <ToolNodeChips :ids="layers" />
    <SegmentedControl
      v-if="views.length > 1"
      v-model="view"
      size="sm"
      :label="t.toolDetails"
      :options="views"
    />
    <ToolChangeView v-if="view === 'changes' && change" :change="change" />
    <img
      v-else-if="picture"
      :src="picture"
      :alt="toolSummary(part) || toolDisplayName(part)"
      :class="classes.image"
    />
    <CodeViewer v-else-if="code" v-bind="code" :key="view" />
  </div>
</template>
