<script setup lang="ts">
import { computed } from 'vue'

import { settingsLine } from '@/theme/settings/layout'

/** A setting that takes any control: a menu, a button, a value. */
const {
  label,
  description,
  stacked = false
} = defineProps<{
  label: string
  description?: string
  /** On a phone the control takes the line below, for wide ones such as menus. */
  stacked?: boolean
}>()
const line = computed(() => settingsLine({ kind: 'row', stacked }))
</script>

<template>
  <div :class="line.root()" data-slot="settings-row">
    <div :class="line.text()">
      <p :class="line.title()">{{ label }}</p>
      <p v-if="description" :class="line.description()">{{ description }}</p>
      <slot name="description" />
    </div>
    <div :class="line.control()"><slot /></div>
  </div>
</template>
