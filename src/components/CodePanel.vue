<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed, defineAsyncComponent, useTemplateRef } from 'vue'

import { JSX_REFERENCE } from '@kalka/design-jsx'
import { useI18n } from '@kalka/vue'

import { useCodePanel } from '@/app/code/panel/use'
import { useEditorStore } from '@/app/editor/active-store'
import HandoffSection from '@/components/handoff/HandoffSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { codePanel } from '@/theme/code/panel'
import statusTheme from '@/theme/feedback/status'

/** The Code tab: the selected layers' handoff notes and their code, live both ways. */
const { active = true } = defineProps<{ active?: boolean }>()

// CodeMirror loads with the first code shown, not with the panel's tab.
const CodeEditor = defineAsyncComponent(() => import('@/components/code-editor/CodeEditor.vue'))
const editor = useTemplateRef<InstanceType<typeof CodeEditor>>('editor')

const store = useEditorStore()
const { code, common } = useI18n()
const ui = codePanel()

const { source, draft, edited, composing, layers, status, error, readOnly, empty, ...panel } =
  useCodePanel({
    active: () => active,
    patchCode: () => editor.value?.patchFromLayers()
  })

const editsDesign = computed(() => source.value === 'design-jsx')
const isHTML = computed(() => source.value === 'html-css')
const sources = computed(() => [
  { value: 'design-jsx' as const, label: code.value.sourceDesignJSX },
  { value: 'tailwind-jsx' as const, label: code.value.sourceTailwindJSX },
  { value: 'html-css' as const, label: code.value.sourceHTMLCSS }
])

const TONES = { idle: 'neutral', updating: 'neutral', updated: 'success', error: 'error' } as const
const tone = computed(() => TONES[status.value])
const statusClass = computed(() => tv(statusTheme)({ tone: tone.value }).text())
const statusText = computed(() => {
  if (readOnly.value) return code.value.generatedReadOnly
  if (status.value === 'updating') return code.value.updating
  if (status.value === 'error') return code.value.previewFailed
  return edited.value ? code.value.updatedLive : code.value.jsxUpToDate
})

const { copy, copied } = useClipboard({ copiedDuring: 2000 })
const { copy: copyReference, copied: referenceCopied } = useClipboard({ copiedDuring: 2000 })
</script>

<template>
  <div data-test-id="code-panel-root" :class="ui.root()">
    <header :class="ui.header()">
      <AppSelect
        data-test-id="code-panel-source"
        :label="code.source"
        :options="sources"
        :model-value="source"
        :ui="{ trigger: ui.source() }"
        @update:model-value="panel.changeSource"
      />
      <Tip v-if="!isHTML" :label="code.copyJSXReference">
        <AppButton
          color="neutral"
          variant="ghost"
          size="xs"
          shape="square"
          data-test-id="code-panel-copy-ref"
          @click="copyReference(JSX_REFERENCE)"
        >
          <icon-hugeicons-check v-if="referenceCopied" :class="ui.done()" />
          <icon-hugeicons-book-open-01 v-else class="size-3" />
        </AppButton>
      </Tip>
    </header>

    <!-- Annotations, dev status, measurements and dev resources of the selected layer. -->
    <HandoffSection v-if="store.state.selectedIds.size > 0" />

    <AppPlaceholder
      v-if="empty"
      data-test-id="code-panel-empty"
      :label="code.noSelection"
      :description="editsDesign ? code.noSelectionDesignJSX : code.noSelectionTailwindJSX"
      :fill="false"
      :ui="{ root: ui.empty() }"
    >
      <template #icon><icon-hugeicons-code class="size-4" /></template>
      <template v-if="editsDesign" #action>
        <AppButton color="neutral" variant="soft" size="xs" @click="composing = true">
          <icon-hugeicons-pencil class="size-3" />
          {{ code.writeJSX }}
        </AppButton>
      </template>
    </AppPlaceholder>

    <div v-else :class="ui.editor()">
      <!-- A new language gets a new editor: parsing one language's large document as another fails. -->
      <CodeEditor
        :key="source"
        ref="editor"
        :language="source"
        :label="isHTML ? code.editorHTMLCSSLabel : code.editorDesignLabel"
        :read-only="readOnly"
        :autofocus="composing"
        :model-value="draft"
        :layer-links="layers.links.value"
        :layer-issues="layers.issues.value"
        :describe-layer="editsDesign ? layers.describe : undefined"
        :layer-snippet="editsDesign ? layers.snippet : undefined"
        @update:model-value="panel.write"
        @active-layers="layers.markActive"
      />
    </div>

    <div v-if="error" role="alert" data-test-id="code-panel-error" :class="ui.error()">
      {{ error }}
    </div>

    <footer v-if="!empty" :class="ui.footer()">
      <span data-test-id="code-panel-status" :data-tone="tone" :class="[ui.status(), statusClass]">
        {{ statusText }}
      </span>
      <div :class="ui.actions()">
        <AppButton
          v-if="edited && !readOnly"
          color="neutral"
          variant="ghost"
          size="xs"
          data-test-id="code-panel-reset"
          @click="panel.reset"
        >
          <icon-hugeicons-rotate-ccw class="size-3" />
          {{ code.reset }}
        </AppButton>
        <AppButton
          color="neutral"
          variant="ghost"
          size="xs"
          data-test-id="code-panel-copy"
          @click="copy(draft)"
        >
          <icon-hugeicons-check v-if="copied" :class="ui.done()" />
          <icon-hugeicons-copy v-else class="size-3" />
          {{ copied ? common.copied : common.copy }}
        </AppButton>
      </div>
    </footer>
  </div>
</template>
