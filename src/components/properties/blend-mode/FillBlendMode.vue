<script setup lang="ts">
import type { BlendMode } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import { useBlendModeOptions } from './use'

/** How a fill mixes with what is under it: a named list, or a button when `compact`. */
const {
  compact = false,
  mode = 'NORMAL',
  preview
} = defineProps<{
  mode?: BlendMode
  compact?: boolean
  /** Shows a mode on the canvas while the pointer rests on it; `null` takes it away. */
  preview: (mode: BlendMode | null) => void
}>()
const emit = defineEmits<{ choose: [mode: BlendMode] }>()

const { panels } = useI18n()
const options = useBlendModeOptions()
</script>

<template>
  <AppSelect
    v-if="compact"
    :model-value="mode"
    :options="options"
    :label="panels.blendMode"
    :preview="preview"
    @update:model-value="(chosen: BlendMode) => emit('choose', chosen)"
  >
    <template #trigger>
      <IconButton
        :label="panels.blendMode"
        :active="mode !== 'NORMAL'"
        data-test-id="fill-picker-blend-mode"
      >
        <icon-hugeicons-droplet class="size-3.5" />
      </IconButton>
    </template>
  </AppSelect>
  <PanelFieldGroup v-else :label="panels.blendMode">
    <AppSelect
      :model-value="mode"
      :options="options"
      :label="panels.blendMode"
      :preview="preview"
      data-property="fill-blend-mode"
      @update:model-value="(chosen: BlendMode) => emit('choose', chosen)"
    />
  </PanelFieldGroup>
</template>
