<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { useRetainedPopup } from '#vue/lifecycle/retention/popup'

/** Classes for the panel, and for the button that opens it unless the owner brings its own. */
export type ColorPickerUI = Partial<Record<'content' | 'swatch', string>>

interface ColorPickerProps {
  color: Color
  ui?: ColorPickerUI
  /** Accessible name of the button. */
  label?: string
}
const { color, ui, label = 'Edit color' } = defineProps<ColorPickerProps>()
const emit = defineEmits<{
  update: [color: Color]
  openChange: [open: boolean]
  /** The color being picked is to be dropped: Escape was pressed, or the panel was put away. */
  cancel: []
}>()

const { open, portalActive } = useRetainedPopup(undefined, () => {
  emit('cancel')
  emit('openChange', false)
})
const swatchStyle = computed(() => ({ background: colorToCSS(color) }))

/** Escape closes the picker alone, not the dialog or selection behind it. */
function cancelOnEscape(event: KeyboardEvent) {
  event.stopPropagation()
  emit('cancel')
}
</script>

<template>
  <PopoverRoot v-model:open="open" @update:open="emit('openChange', $event)">
    <PopoverTrigger as-child>
      <slot name="trigger" :style="swatchStyle">
        <button type="button" :aria-label="label" :class="ui?.swatch" :style="swatchStyle" />
      </slot>
    </PopoverTrigger>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        side="left"
        :side-offset="4"
        :class="ui?.content"
        data-picker-content
        @escape-key-down="cancelOnEscape"
      >
        <slot :color />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
