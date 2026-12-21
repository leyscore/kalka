<script setup lang="ts">
import { Primitive } from 'reka-ui'
import { computed } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'

import { useOptionalBindableValue } from '#vue/primitives/BindableValue/context'

import type { FillSwatchProps, FillSwatchSlotProps, FillSwatchSlots } from './types'
import { fillCategory, fillIsTransparent, fillSwatchBackground } from './useFill'

const { fill, label, as = 'span', asChild = false } = defineProps<FillSwatchProps>()
defineSlots<FillSwatchSlots>()
defineOptions({ inheritAttrs: false })

const binding = useOptionalBindableValue<Color>()

/** The fill as the layer paints it: a solid color bound to a variable shows the variable's. */
const painted = computed(() => {
  const bound = binding?.state.value === 'bound' ? binding.resolvedValue.value : undefined
  return bound && fill.type === 'SOLID' ? { ...fill, color: bound } : fill
})
const swatch = computed<FillSwatchSlotProps>(() => ({
  fill: painted.value,
  color: painted.value.color,
  category: fillCategory(painted.value),
  background: fillSwatchBackground(painted.value),
  transparent: fillIsTransparent(painted.value),
  bindingState: binding?.state.value,
  stateAttrs: binding?.stateAttrs.value
}))
</script>

<template>
  <Primitive
    v-bind="{ ...$attrs, ...swatch.stateAttrs, as, asChild }"
    role="img"
    aria-roledescription="fill swatch"
    :aria-label="label ?? `${swatch.category.toLowerCase()} fill`"
    :data-fill-type="painted.type"
    :data-fill-category="swatch.category"
    :data-transparent="swatch.transparent ? '' : undefined"
    :style="{ '--kalka-fill-swatch-background': swatch.background }"
    data-slot="swatch"
  >
    <slot v-bind="swatch" />
  </Primitive>
</template>
