<script setup lang="ts">
/** A number as it reads while it is not being typed: the value, cut short if need be, and a unit. */
const { value, unit, classes } = defineProps<{
  value: string
  unit?: string
  classes: { value: string; suffix: string }
}>()
</script>

<template>
  <span :class="classes.value">{{ value }}</span>
  <span v-if="unit" :class="classes.suffix">{{ unit }}</span>
</template>
