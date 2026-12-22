<script setup lang="ts">
import { computed } from 'vue'

import type { Stroke } from '@kalka/scene-graph'
import { useI18n, useStrokeControls } from '@kalka/vue'

import LabelledNumber from '@/components/inputs/LabelledNumber.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/** Turns a stroke's dashes on, with how long they are and how far apart. */
const { stroke } = defineProps<{ stroke: Stroke }>()
const emit = defineEmits<{ patch: [changes: Partial<Stroke>] }>()
const { panels } = useI18n()
const { dashState, setDash, setGap, toggleDash } = useStrokeControls()

const DEFAULT_LENGTH = 6
const dashed = computed(() => dashState(stroke).on)
/** A pattern of one number uses it for the gap too. */
const lengths = computed(() => {
  const [dash = DEFAULT_LENGTH, gap = dash] = stroke.dashPattern ?? []
  return { dash, gap }
})
</script>

<template>
  <div class="flex flex-col gap-3 border-b border-border pb-3">
    <div class="flex items-center justify-between gap-2 text-xs text-surface">
      <span>{{ panels.strokeDash }}</span>
      <AppSwitch
        data-property="stroke-dash"
        :label="panels.strokeDash"
        :model-value="dashed"
        @update:model-value="emit('patch', toggleDash(stroke))"
      />
    </div>
    <div v-if="dashed" class="grid grid-cols-2 gap-2">
      <LabelledNumber
        property="stroke-dash-length"
        :label="panels.strokeDashLength"
        :model-value="lengths.dash"
        :min="1"
        @update:model-value="emit('patch', setDash(stroke, $event))"
      />
      <LabelledNumber
        property="stroke-dash-gap"
        :label="panels.strokeDashGap"
        :model-value="lengths.gap"
        :min="1"
        @update:model-value="emit('patch', setGap(stroke, $event))"
      />
    </div>
  </div>
</template>
