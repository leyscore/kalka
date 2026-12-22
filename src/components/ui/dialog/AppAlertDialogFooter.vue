<script setup lang="ts">
import { AlertDialogCancel } from 'reka-ui'

import AppButton from '@/components/ui/button/AppButton.vue'
import type { AppButtonVariant } from '@/theme/button/button'

import AppDialogFooter from './AppDialogFooter.vue'

/** How an alert ends: the way out that changes nothing, then the answers in the slot. */
const { back, variant } = defineProps<{
  /** What the way out says, such as Cancel. */
  back: string
  variant?: AppButtonVariant
}>()
const emit = defineEmits<{ back: [] }>()
</script>

<template>
  <AppDialogFooter>
    <AlertDialogCancel as-child>
      <AppButton :variant="variant" @click="emit('back')">{{ back }}</AppButton>
    </AlertDialogCancel>
    <slot />
  </AppDialogFooter>
</template>
