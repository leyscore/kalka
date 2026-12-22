<script setup lang="ts">
import { computed } from 'vue'

import { MIXED, type MixedValue } from '@kalka/vue'

import AppInput from '@/components/ui/input/AppInput.vue'

/** A text property of an instance: every keystroke shows at once, leaving it ends the edit. */
const { label, value } = defineProps<{ label: string; value: MixedValue<string> }>()
const emit = defineEmits<{ update: [value: string]; commit: [] }>()

/** Instances that disagree show a dash until something is typed. */
const shown = computed(() =>
  value === MIXED
    ? ({ modelValue: '', placeholder: '—', state: 'mixed' } as const)
    : ({ modelValue: value, state: 'idle' } as const)
)
const finish = () => emit('commit')
</script>

<template>
  <AppInput
    v-bind="shown"
    :aria-label="label"
    size="sm"
    tone="panel"
    @blur="finish"
    @enter="finish"
    @update:model-value="(text) => emit('update', String(text))"
  />
</template>
