<script setup lang="ts">
import type { VNode } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'
import { ColorPickerRoot, useI18n } from '@kalka/vue'
import type { OkHCLControls } from '@kalka/vue'

import ColorPickerPanel from '@/components/color-picker-panel/ColorPickerPanel.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'

/** A swatch, or the trigger given instead, that opens the color panel beside it. */
const { color, okhcl = null } = defineProps<{ color: Color; okhcl?: OkHCLControls | null }>()
const emit = defineEmits<{ update: [color: Color]; openChange: [open: boolean]; cancel: [] }>()
const slots = defineSlots<{ trigger?(props: { style: { background: string } }): VNode[] }>()

const { panels } = useI18n()
const parts = {
  content: usePopoverUI({ content: 'w-56 p-2' }).content,
  swatch: 'size-5 shrink-0 cursor-pointer rounded border border-border p-0'
}
</script>

<template>
  <ColorPickerRoot
    :color
    :label="panels.editColor"
    :ui="parts"
    @open-change="emit('openChange', $event)"
    @cancel="emit('cancel')"
  >
    <template v-if="slots.trigger" #trigger="{ style }">
      <slot name="trigger" :style="style" />
    </template>
    <template #default="picked">
      <ColorPickerPanel :color="picked.color" :okhcl @update="emit('update', $event)" />
    </template>
  </ColorPickerRoot>
</template>
