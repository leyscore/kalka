<script setup lang="ts">
import { computed } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { hudButton } from '@/theme/mobile/hud-button'

/** A glass button floating over a phone's canvas; its label is its name, and its text by default. */
const { iconOnly } = defineProps<{ label: string; iconOnly?: boolean }>()

const ui = computed(() => {
  const { base, icon } = hudButton({ iconOnly })
  return { base: base(), icon: icon() }
})
</script>

<template>
  <AppButton :aria-label="label" size="md" shape="pill" :ui="ui">
    <template v-if="$slots.leading" #leading><slot name="leading" /></template>
    <slot>{{ label }}</slot>
  </AppButton>
</template>
