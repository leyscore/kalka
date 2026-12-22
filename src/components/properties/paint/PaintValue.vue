<script setup lang="ts">
import type { Color } from '@kalka/scene-graph/primitives'
import { inputValue, selectTarget, useColorModel } from '@kalka/vue'

import { BindingPill } from '@/components/ui/binding'

/** A solid paint's value: the variable it follows, or its hex color to type over. */
const { color, label, resolvedColor, unavailableLabel, variableName } = defineProps<{
  color: Color
  label: string
  /** The variable's color, when it has one. */
  resolvedColor?: Color
  variableName?: string
  /** Set when the variable is missing, to say so. */
  unavailableLabel?: string
}>()
const emit = defineEmits<{ update: [color: Color] }>()

const { hex, updateHex } = useColorModel({
  color: () => resolvedColor ?? color,
  onUpdate: (next) => emit('update', next)
})
</script>

<template>
  <BindingPill
    v-if="variableName || unavailableLabel"
    class="min-w-0 flex-1"
    :unresolved="Boolean(unavailableLabel)"
    :label="variableName ?? unavailableLabel ?? label"
    :tooltip="unavailableLabel ?? `${variableName} · #${hex}`"
  />
  <input
    v-else
    class="min-w-0 flex-1 border-none bg-transparent font-mono text-[11px] text-surface outline-none"
    data-property="color-hex"
    maxlength="6"
    :aria-label="label"
    :value="hex"
    @focus="selectTarget"
    @change="updateHex(inputValue($event))"
  />
</template>
