<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { isNumberRange } from '@kalka/scene-graph'
import { usePanelMessages } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'

import type { BehaviourRange } from './rows'

/** The numbers a value such as a slider's moves between, and where it starts. */
const { range } = defineProps<{ range: BehaviourRange }>()
const emit = defineEmits<{ change: [range: BehaviourRange] }>()
const panels = usePanelMessages()

/** What the fields show while one is scrubbed; every new range from outside replaces it. */
const shown = ref({ ...range })
watch(
  () => range,
  () => {
    shown.value = { ...range }
  }
)

const fields = computed(() => {
  const { behaviourMax, behaviourMin, behaviourStart, behaviourStep } = panels.value
  return [
    { key: 'min', label: behaviourMin },
    { key: 'max', label: behaviourMax },
    { key: 'step', label: behaviourStep },
    { key: 'default', label: behaviourStart }
  ] as const
})

function show(key: keyof BehaviourRange, value: number) {
  shown.value = { ...shown.value, [key]: value }
}

/** A range nothing can step through is dropped, and the field shows the kept one again. */
function commit(key: keyof BehaviourRange, value: number) {
  const next = { ...range, [key]: value }
  if (isNumberRange(next)) emit('change', next)
  else show(key, range[key])
}
</script>

<template>
  <div class="grid grid-cols-2 gap-1">
    <NumberField
      v-for="{ key, label } in fields"
      :key="key"
      :aria-label="label"
      :data-property="`behaviour-number-${key}`"
      :label="label"
      :model-value="shown[key]"
      @cancel="show(key, range[key])"
      @commit="(value: number) => commit(key, value)"
      @update:model-value="(value) => show(key, value)"
    />
  </div>
</template>
