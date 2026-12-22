<script setup lang="ts">
import { computed } from 'vue'

import type { Effect } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

/** How far a shadow falls, how soft it is and how much it grows. */
const { effect, index, nodeId } = defineProps<{ effect: Effect; index: number; nodeId: string }>()
/** `scrub` previews a value while it is dragged, `commit` ends the edit. */
const emit = defineEmits<{
  scrub: [changes: Partial<Effect>]
  commit: [changes: Partial<Effect>]
}>()
const { panels } = useI18n()

interface ShadowNumber {
  field: 'offsetX' | 'offsetY' | 'radius' | 'spread'
  property: string
  icon: string
  label: string
  value: number
  min?: number
  change: (value: number) => Partial<Effect>
}

const rows = computed<ShadowNumber[][]>(() => [
  [
    {
      field: 'offsetX',
      property: 'effect-offset-x',
      icon: 'X',
      label: panels.value.xAxis,
      value: effect.offset.x,
      change: (x: number) => ({ offset: { ...effect.offset, x } })
    },
    {
      field: 'offsetY',
      property: 'effect-offset-y',
      icon: 'Y',
      label: panels.value.yAxis,
      value: effect.offset.y,
      change: (y: number) => ({ offset: { ...effect.offset, y } })
    }
  ],
  [
    {
      field: 'radius',
      property: 'effect-radius',
      icon: 'B',
      label: panels.value.radius,
      value: effect.radius,
      min: 0,
      change: (radius: number) => ({ radius })
    },
    {
      field: 'spread',
      property: 'effect-spread',
      icon: 'S',
      label: panels.value.spread,
      value: effect.spread,
      change: (spread: number) => ({ spread })
    }
  ]
])
</script>

<template>
  <div v-for="(row, at) in rows" :key="at" class="flex items-center gap-1.5">
    <Tip v-for="number in row" :key="number.field" :label="number.label">
      <VariableNumberField
        :data-property="number.property"
        :icon="number.icon"
        :aria-label="number.label"
        :node-id="nodeId"
        :binding-path="`effects/${index}/${number.field}`"
        :model-value="number.value"
        :min="number.min"
        @update:model-value="emit('scrub', number.change($event))"
        @commit="(value) => emit('commit', number.change(value))"
      />
    </Tip>
  </div>
</template>
