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
const {
  label,
  preview,
  segments,
  tips = true,
  ui,
  value
} = defineProps<{
  /** The value in force; null when nothing is chosen. */
  value: T | null
  segments: readonly IconSegment<T>[]
  label: string
  /** Turned off where the icons say enough. */
  tips?: boolean
  /** Tries a value out while the pointer is over it; `null` takes it away. */
  preview?: (value: T | null) => void
  ui?: SegmentedControlUI
}>()
const emit = defineEmits<{ choose: [value: T] }>()

/** The control speaks in plain strings; only the values given to it come back. */
const find = (picked: string | null) => segments.find((segment) => segment.value === picked)

function choose(picked: string) {
  const segment = find(picked)
  if (segment) emit('choose', segment.value)
}

const tryOut = (hovered: string | null) => preview?.(find(hovered)?.value ?? null)
</script>

<template>
  <SegmentedControl
    :model-value="value ?? ''"
    :preview="preview && tryOut"
    :options="[...segments]"
    :label="label"
    :ui="ui"
    @change="choose"
  >
    <template #option="{ option }">
      <Tip v-if="tips" :label="option.label">
        <span class="flex items-center justify-center">
          <component :is="find(option.value)?.icon" class="size-3.5" />
        </span>
      </Tip>
      <component :is="find(option.value)?.icon" v-else class="size-3.5" />
    </template>
  </SegmentedControl>
</template>
