<script setup lang="ts">
import { computed } from 'vue'

import { useCollaborationMessages, useI18n, usePrototypeMessages } from '@kalka/vue'

import { resolvedAppTheme } from '@/app/shell/theme'
import BrandMark from '@/components/brand/BrandMark.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { workspacePill } from '@/theme/workspace-pill'

interface Choice {
  value: string
  label: string
  /** What is shown when the label says more, such as why it is not available. */
  text?: string
  disabled?: boolean
}

/**
 * The pill of the canvas-only layout: the document's name and the way back to the panels. In
 * preview it says so, resets the controls and leaves preview; presenting a page with several
 * flows, it picks the flow to play, as Figma's flow list in presentation view.
 */
const {
  mode,
  flows = [],
  flowId = null,
  personas = [],
  persona = 'default'
} = defineProps<{
  documentName: string
  mode: 'collapsed' | 'preview'
  /** Shown next to the button that restores the panels or ends the preview. */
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
  share: []
  persona: [persona: string]
}>()

const { editor } = useI18n()
const prototype = usePrototypeMessages()
const collaboration = useCollaborationMessages()

const shortNames = computed(() => new Map(personas.map(({ value, text }) => [value, text])))
const styles = computed(() => workspacePill({ mode }))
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
      <template v-if="personas.length > 0">
        <span :class="styles.lead()">{{ prototype.viewAs }}</span>
        <SegmentedControl
          data-property="preview-persona"
          :label="prototype.viewAs"
          :options="personas"
          :model-value="persona"
          @change="emit('persona', $event)"
        >
          <template #option="{ option }">
            <span>{{ shortNames.get(option.value) ?? option.label }}</span>
          </template>
        </SegmentedControl>
      </template>
      <AppButton data-property="preview-reset" size="xs" variant="soft" @click="emit('reset')">
        <icon-hugeicons-rotate-ccw class="size-3" />
        {{ editor.resetPreview }}
      </AppButton>
      <AppButton data-property="preview-share" size="xs" variant="soft" @click="emit('share')">
        <icon-hugeicons-share-01 class="size-3" />
        {{ collaboration.share }}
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
