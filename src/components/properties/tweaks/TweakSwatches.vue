<script setup lang="ts">
import { computed } from 'vue'

import { TWEAK_SWATCHES, tweakSwatchColor, type Color } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

import Tip from '@/components/ui/overlay/Tip.vue'
import { tweakPicker } from '@/theme/tweaks'

/** The accent's color picked from swatches; the first is the design's own. */
const { label, originalLabel, modelValue, anchor } = defineProps<{
  label: string
  originalLabel: string
  modelValue: number
  anchor?: Color
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const ui = tweakPicker()
const swatches = computed(() =>
  [0, ...TWEAK_SWATCHES.map((_, index) => index + 1)].map((index) => {
    const color = tweakSwatchColor(index, anchor)
    return {
      index,
      css: color ? colorToCSS({ ...color, a: 1 }) : 'transparent',
      name: index === 0 ? originalLabel : (TWEAK_SWATCHES[index - 1] ?? '').toUpperCase()
    }
  })
)
</script>

<template>
  <div :class="ui.root()" data-tweak="color">
    <span :class="ui.label()">{{ label }}</span>
    <div :class="ui.swatches()" role="radiogroup" :aria-label="label">
      <Tip v-for="swatch in swatches" :key="swatch.index" :label="swatch.name">
        <button
          type="button"
          role="radio"
          :aria-checked="modelValue === swatch.index"
          :aria-label="swatch.name"
          :data-active="modelValue === swatch.index"
          :class="ui.swatch()"
          :style="{ background: swatch.css }"
          @click="emit('update:modelValue', swatch.index)"
        />
      </Tip>
    </div>
  </div>
</template>
