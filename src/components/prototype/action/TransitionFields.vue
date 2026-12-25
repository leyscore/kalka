<script setup lang="ts">
import { computed } from 'vue'

import { easingSpring, type PrototypeTransition } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import { changeEasing } from '@/app/prototype/edit'
import NumberField from '@/components/inputs/NumberField.vue'
import { DIRECTIONAL, directionOptions, easingOptions } from '@/components/prototype/options'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppCheckRow from '@/components/ui/toggle/AppCheckRow.vue'
import { prototypePanel } from '@/theme/prototype/panel'

import EasingEditor from './EasingEditor.vue'

/** How a change of screen moves: its direction, matched layers, easing and duration. */
const { transition } = defineProps<{ transition: PrototypeTransition }>()
const emit = defineEmits<{ update: [transition: PrototypeTransition] }>()
const m = usePrototypeMessages()
const theme = prototypePanel()

const directional = computed(() => DIRECTIONAL.has(transition.type))
const custom = computed(() => transition.easing.type.startsWith('CUSTOM_'))
/** A spring settles in its own time, so it has no duration to set. */
const timed = computed(() => !easingSpring(transition.easing))

const set = (changes: Partial<PrototypeTransition>) => emit('update', { ...transition, ...changes })
</script>

<template>
  <template v-if="directional">
    <AppSelect
      data-property="prototype-direction"
      :label="m.direction"
      :options="directionOptions(m)"
      :model-value="transition.direction"
      @update:model-value="set({ direction: $event })"
    />
    <AppCheckRow
      :label="m.matchLayers"
      :model-value="transition.matchLayers"
      @update:model-value="set({ matchLayers: $event })"
    />
  </template>
  <PanelItemRow>
    <AppSelect
      data-property="prototype-easing"
      :label="m.easing"
      :options="easingOptions(m)"
      :ui="{ trigger: theme.shared() }"
      :model-value="transition.easing.type"
      @update:model-value="set({ easing: changeEasing(transition.easing, $event) })"
    />
    <div v-if="timed" :class="theme.number()">
      <NumberField
        suffix="ms"
        data-property="prototype-duration"
        :aria-label="m.duration"
        :min="1"
        :step="50"
        :model-value="Math.round(transition.duration * 1000)"
        @commit="(ms: number) => set({ duration: Math.max(1, ms) / 1000 })"
      />
    </div>
  </PanelItemRow>
  <EasingEditor v-if="custom" :easing="transition.easing" @update="set({ easing: $event })" />
</template>
