<script setup lang="ts">
import type { Color } from '@kalka/scene-graph/primitives'
import { ColorInputRoot, selectTarget, takeTyped } from '@kalka/vue'
import type { OkHCLControls } from '@kalka/vue'

import { colorField } from '@/theme/color-picker'

import ColorPicker from './ColorPicker.vue'

/** A color on one line: its picker and its hex code, which can be typed when `editable`. */
defineOptions({ inheritAttrs: false })
const {
  color,
  editable = false,
  okhcl = null
} = defineProps<{ color: Color; editable?: boolean; okhcl?: OkHCLControls | null }>()
const emit = defineEmits<{ update: [color: Color]; openChange: [open: boolean] }>()

const ui = colorField()
</script>

<template>
  <ColorInputRoot v-slot="{ hex, actions }" :color @update="emit('update', $event)">
    <div v-bind="$attrs" :class="ui.row()">
      <ColorPicker
        :color
        :okhcl
        @update="actions.updateColor"
        @open-change="emit('openChange', $event)"
      />
      <input
        v-if="editable"
        :value="hex"
        :class="ui.input()"
        data-test-id="color-hex-input"
        @focus="selectTarget"
        @change="actions.updateFromHex(takeTyped($event, hex))"
      />
      <span v-else :class="ui.text()">{{ hex }}</span>
    </div>
  </ColorInputRoot>
</template>
