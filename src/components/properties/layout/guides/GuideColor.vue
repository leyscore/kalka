<script setup lang="ts">
import { clamp } from 'es-toolkit/math'

import type { Color } from '@kalka/scene-graph/primitives'
import { useI18n } from '@kalka/vue'

import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

/** A guide's color, and how much it hides: choosing a color keeps its opacity. */
const { color } = defineProps<{ color: Color }>()
const emit = defineEmits<{ change: [color: Color] }>()
const { panels } = useI18n()
</script>

<template>
  <PanelFieldGroup :label="panels.gridColor">
    <div class="flex items-center gap-1.5">
      <ColorInput
        class="min-w-0 flex-1"
        :color="color"
        editable
        @update="emit('change', { ...$event, a: color.a })"
      />
      <Tip :label="panels.opacity">
        <NumberField
          class="w-14"
          suffix="%"
          :model-value="Math.round(color.a * 100)"
          :min="0"
          :max="100"
          :aria-label="panels.opacity"
          @commit="emit('change', { ...color, a: clamp($event / 100, 0, 1) })"
        />
      </Tip>
    </div>
  </PanelFieldGroup>
</template>
