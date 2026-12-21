<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { constraintPins, useI18n } from '@kalka/vue'
import type { ConstraintAxis, ConstraintsControlActions, ConstraintValue } from '@kalka/vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import constraintsTheme from '@/theme/constraints'

const { horizontal, vertical, actions } = defineProps<{
  horizontal: ConstraintValue
  vertical: ConstraintValue
  actions: ConstraintsControlActions
}>()

const { panels } = useI18n()
const theme = tv(constraintsTheme)

/** The pins in the order they are tabbed through: the four edges, then the two center lines. */
const PINS = [
  { axis: 'horizontal', edge: 'leading', at: 'horizontalLeading', name: 'constraintLeft' },
  { axis: 'horizontal', edge: 'trailing', at: 'horizontalTrailing', name: 'constraintRight' },
  { axis: 'vertical', edge: 'leading', at: 'verticalLeading', name: 'constraintTop' },
  { axis: 'vertical', edge: 'trailing', at: 'verticalTrailing', name: 'constraintBottom' },
  {
    axis: 'horizontal',
    edge: 'center',
    at: 'horizontalCenter',
    name: 'constraintHorizontalCenter'
  },
  { axis: 'vertical', edge: 'center', at: 'verticalCenter', name: 'constraintVerticalCenter' }
] as const
type Pin = (typeof PINS)[number]

const held = computed(() => ({
  horizontal: constraintPins(horizontal),
  vertical: constraintPins(vertical)
}))
const scales = computed(() => held.value.horizontal.scale || held.value.vertical.scale)
const diagram = computed(() => slotClasses(theme({ scale: scales.value })))
const pins = computed(() =>
  PINS.map((pin) => {
    const active = held.value[pin.axis][pin.edge]
    const classes = slotClasses(theme({ active, pinPosition: pin.at }))
    return { ...pin, active, classes, label: panels.value[pin.name] }
  })
)

/** Shift keeps the pin of the opposite edge, so both hold and the layer stretches. */
function press(axis: ConstraintAxis, edge: Pin['edge'], { shiftKey }: MouseEvent) {
  if (edge === 'center') actions.setCenter(axis)
  else actions.togglePin(axis, edge, shiftKey)
}
</script>

<template>
  <div
    role="group"
    data-slot="diagram"
    :data-scale="scales || undefined"
    :aria-label="panels.constraints"
    :class="diagram.diagram"
  >
    <Tip v-for="{ active, at, axis, classes, edge, label } in pins" :key="at" :label="label">
      <button
        type="button"
        data-slot="pin"
        :data-axis="axis"
        :data-edge="edge"
        :aria-label="label"
        :aria-pressed="active"
        :class="classes.pin"
        @click="press(axis, edge, $event)"
      >
        <span :class="classes.pinMark" />
      </button>
    </Tip>
    <span v-if="scales" data-slot="scale-badge" :class="diagram.scaleBadge">
      {{ panels.constraintScale }}
    </span>
  </div>
</template>
