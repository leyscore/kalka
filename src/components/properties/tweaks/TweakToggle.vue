<script setup lang="ts">
import { tweakPicker } from '@/theme/tweaks'

/** A tweak that is on or off, such as dark mode: the whole bar flips it. */
const { kind, label, modelValue } = defineProps<{
  kind: string
  label: string
  modelValue: number
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const ui = tweakPicker()
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue === 1"
    :class="
      ui.root({
        class: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-panel-focus'
      })
    "
    :data-tweak="kind"
    @click="emit('update:modelValue', modelValue === 1 ? 0 : 1)"
  >
    <span :class="ui.label()">{{ label }}</span>
    <span :class="ui.switch()" :data-on="modelValue === 1" aria-hidden="true">
      <span :class="ui.knob()" :data-on="modelValue === 1" />
    </span>
  </button>
</template>
