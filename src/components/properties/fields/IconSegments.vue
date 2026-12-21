<script lang="ts">
import type { Component } from 'vue'

export interface IconSegment<T extends string> {
  value: T
  label: string
  icon: Component
}
</script>

<script setup lang="ts" generic="T extends string">
import Tip from '@/components/ui/overlay/Tip.vue'
import SegmentedControl, {
  type SegmentedControlUI
} from '@/components/ui/select/SegmentedControl.vue'

/** A property with a few values, each an icon named by its tooltip. */
const { label, segments, ui, value } = defineProps<{
  value: T
  segments: readonly IconSegment<T>[]
  label: string
  ui?: SegmentedControlUI
}>()
const emit = defineEmits<{ choose: [value: T] }>()

/** The control speaks in plain strings; only the values given to it come back. */
function choose(picked: string) {
  const segment = segments.find((candidate) => candidate.value === picked)
  if (segment) emit('choose', segment.value)
}
</script>

<template>
  <SegmentedControl
    :model-value="value"
    :options="[...segments]"
    :label="label"
    :ui="ui"
    @change="choose"
  >
    <template #option="{ option }">
      <Tip :label="option.label">
        <span class="flex items-center justify-center">
          <component
            :is="segments.find((segment) => segment.value === option.value)?.icon"
            class="size-3.5"
          />
        </span>
      </Tip>
    </template>
  </SegmentedControl>
</template>
