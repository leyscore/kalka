<script setup lang="ts">
import { useConstraints } from '#vue/controls/constraints/use'
import type {
  ConstraintsControlActions,
  ConstraintsControlRootSlots
} from '#vue/primitives/ConstraintsControl/types'

defineSlots<ConstraintsControlRootSlots>()

const { active, isMulti, horizontal, vertical, setAxis, togglePin } = useConstraints()
const actions: ConstraintsControlActions = {
  setHorizontal: (constraint) => setAxis('horizontal', constraint),
  setVertical: (constraint) => setAxis('vertical', constraint),
  setCenter: (axis) => setAxis(axis, 'CENTER'),
  togglePin
}
</script>

<template>
  <slot v-bind="{ active, isMulti, horizontal, vertical, actions }" />
</template>
