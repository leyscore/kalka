<script setup lang="ts">
import { clamp } from 'es-toolkit/math'
import { computed } from 'vue'

import type { Effect } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import EffectMeasure, { type Measure } from './EffectMeasure.vue'

/** An effect's own values: a shadow's offset, blur, spread and color, or a blur's radius. */
const { effect, shadow } = defineProps<{ effect: Effect; shadow: boolean }>()
/** `scrub` follows a drag; `change` is the value it, or typing, ends on. */
const emit = defineEmits<{
  scrub: [changes: Partial<Effect>]
  change: [changes: Partial<Effect>]
}>()
const { panels } = useI18n()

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

const opacity = computed<Measure>(() => ({
  suffix: '%',
  label: panels.value.opacity,
  property: 'effect-opacity',
  value: Math.round(effect.color.a * 100),
  min: 0,
  max: 100,
  changes: (percent) => ({ color: { ...effect.color, a: clamp(percent / 100, 0, 1) } })
}))
</script>

<template>
  <div class="flex flex-col gap-1.5 py-2" data-slot="effect-settings">
    <template v-if="shadow">
      <div v-for="(row, at) in shadowRows" :key="at" class="flex items-center gap-1.5">
        <Tip v-for="measure in row" :key="measure.property" :label="measure.label">
          <EffectMeasure
            :measure="measure"
            @scrub="emit('scrub', $event)"
            @change="emit('change', $event)"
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
        <Tip :label="opacity.label">
          <EffectMeasure
            class="w-14"
            :measure="opacity"
            @scrub="emit('scrub', $event)"
            @change="emit('change', $event)"
          />
        </Tip>
      </div>
    </template>
    <EffectMeasure
      v-else
      class="w-24 flex-none"
      :measure="blur"
      @scrub="emit('scrub', $event)"
      @change="emit('change', $event)"
    />
  </div>
</template>
