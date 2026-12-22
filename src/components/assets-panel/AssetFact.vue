<script setup lang="ts">
import { slotClasses } from '@/components/ui/styles'
import { assetDetails } from '@/theme/assets/details'

/** One titled thing known of a component, in the dialog about it. */
const { heading } = defineProps<{ heading: string }>()
const classes = slotClasses(assetDetails())
</script>

<template>
  <section>
    <h3 :class="classes.heading">{{ heading }}</h3>
    <slot />
  </section>
</template>
