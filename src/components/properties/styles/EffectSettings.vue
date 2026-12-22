<script setup lang="ts">
import { clamp } from 'es-toolkit/math'
import { computed } from 'vue'

import type { Effect } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

/** An effect's own values: a shadow's offset, blur, spread and color, or a blur's radius. */
const { effect, shadow } = defineProps<{ effect: Effect; shadow: boolean }>()
/** `scrub` follows a drag; `change` is the value it, or typing, ends on. */
const emit = defineEmits<{
  scrub: [changes: Partial<Effect>]
  change: [changes: Partial<Effect>]
}>()
const { panels } = useI18n()

interface Measure {
  icon: string
  label: string
  property: string
  value: number
  min?: number
  changes: (value: number) => Partial<Effect>
}

const blur = computed<Measure>(() => ({
  icon: 'B',
  label: panels.value.radius,
  property: 'effect-radius',
  value: effect.radius,
  min: 0,
  changes: (radius) => ({ radius })
}))

const shadowRows = computed<Measure[][]>(() => {
  const { offset, spread } = effect
  return [
    [
      {
        icon: 'X',
        label: panels.value.xAxis,
        property: 'effect-offset-x',
        value: offset.x,
        changes: (x) => ({ offset: { ...offset, x } })
      },
      {
        icon: 'Y',
        label: panels.value.yAxis,
        property: 'effect-offset-y',
        value: offset.y,
        changes: (y) => ({ offset: { ...offset, y } })
      }
    ],
    [
      blur.value,
      {
        icon: 'S',
        label: panels.value.spread,
        property: 'effect-spread',
        value: spread,
        changes: (value) => ({ spread: value })
      }
    ]
  ]
})

const withOpacity = (percent: number) => ({
  color: { ...effect.color, a: clamp(percent / 100, 0, 1) }
})
</script>

<template>
  <div class="flex flex-col gap-1.5 py-2" data-slot="effect-settings">
    <template v-if="shadow">
      <div v-for="(row, at) in shadowRows" :key="at" class="flex items-center gap-1.5">
        <Tip v-for="measure in row" :key="measure.property" :label="measure.label">
          <NumberField
            :icon="measure.icon"
            :model-value="measure.value"
            :min="measure.min"
            :aria-label="measure.label"
            :data-property="measure.property"
            @update:model-value="emit('scrub', measure.changes($event))"
            @commit="(value: number) => emit('change', measure.changes(value))"
          />
        </Tip>
      </div>
      <div class="flex items-center gap-1.5">
        <ColorInput
          class="min-w-0 flex-1"
          editable
          :color="effect.color"
          @update="emit('change', { color: $event })"
        />
        <Tip :label="panels.opacity">
          <NumberField
            class="w-14"
            suffix="%"
            :model-value="Math.round(effect.color.a * 100)"
            :min="0"
            :max="100"
            :aria-label="panels.opacity"
            data-property="effect-opacity"
            @update:model-value="emit('scrub', withOpacity($event))"
            @commit="(value: number) => emit('change', withOpacity(value))"
          />
        </Tip>
      </div>
    </template>
    <NumberField
      v-else
      class="w-24 flex-none"
      :icon="blur.icon"
      :model-value="blur.value"
      :min="blur.min"
      :aria-label="blur.label"
      :data-property="blur.property"
      @update:model-value="emit('scrub', blur.changes($event))"
      @commit="(value: number) => emit('change', blur.changes(value))"
    />
  </div>
</template>
