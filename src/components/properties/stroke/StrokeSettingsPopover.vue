<script setup lang="ts">
import type { Stroke } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import SettingsFlyout from '@/components/properties/panel/SettingsFlyout.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

import StrokeDashControls from './StrokeDashControls.vue'
import StrokeDrawControls from './StrokeDrawControls.vue'
import StrokeGeometryControls from './StrokeGeometryControls.vue'

/** The rest of a stroke's settings: dashes, brush and width, ends and joins. */
const { stroke } = defineProps<{
  /** The stroke whose dashes to edit; left out when the layers have different ones. */
  stroke?: Stroke
}>()
const emit = defineEmits<{ patch: [changes: Partial<Stroke>] }>()
const { panels } = useI18n()
</script>

<template>
  <SettingsFlyout :heading="panels.strokeSettings">
    <template #trigger>
      <IconButton size="xs" data-property="stroke-settings" :label="panels.strokeSettings">
        <icon-hugeicons-sliders-horizontal class="size-3.5" />
      </IconButton>
    </template>
    <div class="flex flex-col gap-3 p-3">
      <StrokeDashControls v-if="stroke" :stroke="stroke" @patch="emit('patch', $event)" />
      <StrokeDrawControls />
      <StrokeGeometryControls />
    </div>
  </SettingsFlyout>
</template>
