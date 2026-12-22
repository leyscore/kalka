<script setup lang="ts">
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle
} from 'reka-ui'

import AppButton from '@/components/ui/button/AppButton.vue'

import AppAlertDialogRoot from './AppAlertDialogRoot.vue'
import AppDialogBody from './AppDialogBody.vue'
import AppDialogFooter from './AppDialogFooter.vue'

/** The confirm button's colour for each tone: a warning still confirms in the accent. */
const TONES = {
  danger: 'error',
  warning: 'primary',
  primary: 'primary',
  neutral: 'neutral'
} as const

/** Asks before something that cannot be taken back, such as deleting; cancel comes first. */
const { tone = 'primary' } = defineProps<{
  /** The question, then what answering yes will do. */
  heading: string
  description?: string
  tone?: keyof typeof TONES
  confirmLabel: string
  /** The owner is not ready for a yes, or is already carrying it out. */
  confirmDisabled?: boolean
  confirmLoading?: boolean
  cancelLabel: string
}>()
defineEmits<{ cancel: []; confirm: [] }>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <AppAlertDialogRoot v-model:open="open">
    <div class="border-b border-border px-4 py-3">
      <AlertDialogTitle class="text-md font-semibold text-surface">
        {{ heading }}
      </AlertDialogTitle>
    </div>
    <AppDialogBody v-if="description">
      <AlertDialogDescription class="text-xs text-muted">
        {{ description }}
      </AlertDialogDescription>
    </AppDialogBody>
    <AppDialogFooter>
      <AlertDialogCancel as-child>
        <AppButton @click="$emit('cancel')">{{ cancelLabel }}</AppButton>
      </AlertDialogCancel>
      <AlertDialogAction as-child>
        <AppButton
          variant="solid"
          :color="TONES[tone]"
          :loading="confirmLoading"
          :disabled="confirmDisabled"
          @click="$emit('confirm')"
        >
          {{ confirmLabel }}
        </AppButton>
      </AlertDialogAction>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
