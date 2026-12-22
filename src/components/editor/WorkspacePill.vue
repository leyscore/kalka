<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, usePrototypeMessages } from '@kalka/vue'

import { resolvedAppTheme } from '@/app/shell/theme'
import BrandMark from '@/components/brand/BrandMark.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { workspacePill } from '@/theme/workspace-pill'

interface Choice {
  value: string
  label: string
  disabled?: boolean
}

/**
 * The pill of the canvas-only layout: the document's name and the way back to the panels. In
 * preview it says so, resets the controls and leaves preview; presenting a page with several
 * flows, it picks the flow to play, as Figma's flow list in presentation view.
 */
const {
  flows = [],
  flowId = null,
  personas = [],
  persona = 'default'
} = defineProps<{
  documentName: string
  mode: 'collapsed' | 'preview'
  /** The shortcut of the way back: Toggle UI, or leaving preview. */
  shortcut: string
  /** The page's flows, by the frame each starts at. */
  flows?: Choice[]
  /** The flow presented now, if it started at one. */
  flowId?: string | null
  /** Who the prototype can be seen as; none when previewing without a prototype. */
  personas?: Choice[]
  /** Who it is seen as now. */
  persona?: string
}>()
const emit = defineEmits<{
  showUi: []
  reset: []
  leave: []
  flow: [startId: string]
  window: []
  persona: [persona: string]
}>()

const { editor } = useI18n()
const prototype = usePrototypeMessages()

/** Seen as anyone, the persona field says what it is for; then it names who was picked. */
const personaLabel = computed(() => {
  if (persona === 'default') return prototype.value.viewAs
  return personas.find(({ value }) => value === persona)?.label
})

const styles = workspacePill()
</script>

<template>
  <div :data-mode="mode" :class="styles.root()">
    <BrandMark variant="app-icon" :appearance="resolvedAppTheme" class="size-6" />
    <span data-test-id="editor-document-name" :class="styles.name()">{{ documentName }}</span>
    <IconButton
      v-if="mode === 'collapsed'"
      data-test-id="editor-show-ui"
      :label="editor.showUI({ shortcut })"
      class="ml-1"
      @click="emit('showUi')"
    >
      <icon-hugeicons-sidebar-left class="size-3.5" />
    </IconButton>
    <template v-else>
      <span :class="styles.badge()">
        <icon-hugeicons-play class="size-3" />
        {{ editor.previewing }}
      </span>
      <AppSelect
        v-if="flows.length > 1"
        data-property="preview-flow"
        :label="prototype.flows"
        :placeholder="prototype.flows"
        :options="flows"
        :model-value="flowId ?? ''"
        @update:model-value="(startId) => startId && emit('flow', startId)"
      />
      <AppSelect
        v-if="personas.length > 0"
        data-property="preview-persona"
        :label="prototype.viewAs"
        :display-label="personaLabel"
        :options="personas"
        :model-value="persona"
        @update:model-value="(picked) => picked && emit('persona', picked)"
      />
      <AppButton data-property="preview-reset" size="xs" variant="soft" @click="emit('reset')">
        <icon-hugeicons-rotate-ccw class="size-3" />
        {{ editor.resetPreview }}
      </AppButton>
      <IconButton
        data-property="preview-window"
        :label="editor.openPreviewWindow"
        @click="emit('window')"
      >
        <icon-hugeicons-link-square-02 class="size-3.5" />
      </IconButton>
      <IconButton
        data-property="preview-leave"
        :label="editor.leavePreview({ shortcut })"
        @click="emit('leave')"
      >
        <icon-hugeicons-x class="size-3.5" />
      </IconButton>
    </template>
  </div>
</template>
