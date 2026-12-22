<script setup lang="ts">
import { computed, normalizeClass, type HTMLAttributes } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { hudButton } from '@/theme/mobile/hud-button'

/** A glass button floating over a phone's canvas; its label is its name, and its text by default. */
defineOptions({ inheritAttrs: false })
const {
  label,
  iconOnly = false,
  disabled = false,
  class: className
} = defineProps<{
  label: string
  iconOnly?: boolean
  disabled?: boolean
  class?: HTMLAttributes['class']
}>()

const ui = computed(() => {
  const { base, icon } = hudButton({ iconOnly })
  return { base: base({ class: normalizeClass(className) }), icon: icon() }
})
</script>

<template>
  <AppButton
    v-bind="$attrs"
    :aria-label="label"
    :disabled="disabled"
    size="md"
    shape="pill"
    :ui="ui"
  >
    <template v-if="$slots.leading" #leading><slot name="leading" /></template>
    <slot>{{ label }}</slot>
  </AppButton>
</template>
