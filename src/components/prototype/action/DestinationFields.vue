<script setup lang="ts">
import { computed } from 'vue'

import type { PrototypeNodeAction, Vector } from '@kalka/scene-graph'
import { usePrototypeMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { changeAnimation } from '@/app/prototype/edit'
import NumberField from '@/components/inputs/NumberField.vue'
import { animationOptions } from '@/components/prototype/options'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppCheckRow from '@/components/ui/toggle/AppCheckRow.vue'

import { useActionTargets } from './targets'
import TransitionFields from './TransitionFields.vue'

/** An action that goes to a screen, an overlay, a variant or a layer: where, and how it moves. */
const { action } = defineProps<{ action: PrototypeNodeAction }>()
const emit = defineEmits<{ update: [action: PrototypeNodeAction] }>()
const store = useEditorStore()
const m = usePrototypeMessages()
const { destinations, triggerHeight } = useActionTargets()

const set = (changes: Partial<PrototypeNodeAction>) => emit('update', { ...action, ...changes })

/** Whether it opens an overlay that is placed by hand: Figma's Manual position. */
const placedByHand = useSceneComputed(
  () =>
    action.navigation === 'OVERLAY' &&
    !!action.destinationId &&
    store.graph.getNode(action.destinationId)?.overlayPositionType === 'MANUAL'
)
/** Where that overlay opens from the layer's corner: just below the layer until it is moved. */
const offset = computed<Vector>(
  () => action.overlayRelativePosition ?? { x: 0, y: triggerHeight.value }
)
const moveOverlay = (to: Partial<Vector>) =>
  set({ overlayRelativePosition: { ...offset.value, ...to } })
</script>

<template>
  <AppSelect
    data-property="prototype-destination"
    :label="m.destination"
    :placeholder="m.none"
    :options="destinations(action.navigation)"
    :model-value="action.destinationId ?? ''"
    @update:model-value="set({ destinationId: $event || null })"
  />
  <PanelItemRow v-if="placedByHand" data-property="prototype-overlay-offset">
    <NumberField
      label="X"
      :aria-label="`${m.position} X`"
      :model-value="Math.round(offset.x)"
      @commit="(x: number) => moveOverlay({ x })"
    />
    <NumberField
      label="Y"
      :aria-label="`${m.position} Y`"
      :model-value="Math.round(offset.y)"
      @commit="(y: number) => moveOverlay({ y })"
    />
  </PanelItemRow>
  <AppCheckRow
    v-if="action.navigation === 'NAVIGATE'"
    :label="m.preserveScroll"
    :model-value="action.preserveScrollPosition"
    @update:model-value="set({ preserveScrollPosition: $event })"
  />
  <AppSelect
    data-property="prototype-animation"
    :label="m.animation"
    :options="animationOptions(m)"
    :model-value="action.transition?.type ?? 'INSTANT'"
    @update:model-value="emit('update', changeAnimation(action, $event))"
  />
  <TransitionFields
    v-if="action.transition"
    :transition="action.transition"
    @update="set({ transition: $event })"
  />
</template>
