<script setup lang="ts">
import type { Effect } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'
import {
  BindableValueRoot,
  fromPercent,
  toPercent,
  useColorBindingProvider,
  useI18n
} from '@kalka/vue'

import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import ColorVariablePicker from '@/components/properties/binding/ColorVariablePicker.vue'
import { BindingPill } from '@/components/ui/binding'
import Tip from '@/components/ui/overlay/Tip.vue'

/** An effect's color and opacity, or the variable that sets both. */
const { color, index, nodeId } = defineProps<{ color: Color; index: number; nodeId: string }>()
/** `scrub` previews the opacity while it is dragged, `commit` ends it, `change` is one pick. */
const emit = defineEmits<{
  scrub: [changes: Partial<Effect>]
  commit: [changes: Partial<Effect>]
  change: [changes: Partial<Effect>]
}>()
const { panels } = useI18n()
const provider = useColorBindingProvider()

const faded = (percent: number) => ({ color: { ...color, a: fromPercent(percent) } })
</script>

<template>
  <BindableValueRoot
    v-slot="{ bindingId, state, variable }"
    batch-label="Change effect color"
    :provider="provider"
    :targets="[{ nodeId, path: `effects/${index}/color` }]"
    :value="color"
  >
    <div class="flex items-center gap-1.5">
      <BindingPill
        v-if="variable || state === 'unresolved'"
        class="min-w-0 flex-1"
        :label="variable?.name ?? bindingId ?? panels.unresolvedVariable"
        :unresolved="state === 'unresolved'"
      />
      <ColorInput
        v-else
        editable
        class="min-w-0 flex-1"
        :color="color"
        @update="emit('change', { color: $event })"
      />
      <Tip v-if="!variable" :label="panels.opacity">
        <NumberField
          class="w-14"
          data-property="effect-opacity"
          suffix="%"
          :model-value="toPercent(color.a)"
          :min="0"
          :max="100"
          @update:model-value="emit('scrub', faded($event))"
          @commit="(percent) => emit('commit', faded(percent))"
        />
      </Tip>
      <ColorVariablePicker :color="color" />
    </div>
  </BindableValueRoot>
</template>
