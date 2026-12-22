<script setup lang="ts">
import { defineComponent, KeepAlive, toRef } from 'vue'

import { provideRetainedActivity } from '@kalka/vue'

/**
 * Keeps a panel's components while another one is shown, so coming back to it is instant, and
 * lets the panel know when it is hidden. They go with the editor view that holds them.
 */
const { active } = defineProps<{ active: boolean }>()
provideRetainedActivity(toRef(() => active))

/** `KeepAlive` holds a component, not a slot, so the panel's content is wrapped in one. */
const Kept = defineComponent(
  (_props, { slots }) =>
    () =>
      slots.default?.(),
  {
    name: 'RetainedPanelContent'
  }
)
</script>

<template>
  <KeepAlive :max="1">
    <Kept v-if="active"><slot /></Kept>
  </KeepAlive>
</template>
