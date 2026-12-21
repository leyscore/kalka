<script setup lang="ts">
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle
} from 'reka-ui'

import AppButton from '@/components/ui/button/AppButton.vue'
import type { AppButtonColor } from '@/theme/button/button'

import AppAlertDialogRoot from './AppAlertDialogRoot.vue'
import AppDialogBody from './AppDialogBody.vue'
import AppDialogFooter from './AppDialogFooter.vue'

type Tone = 'neutral' | 'primary' | 'warning' | 'danger'

/** Asks before something that cannot be taken back, such as deleting; cancel comes first. */
const {
  confirmDisabled = false,
  confirmLoading = false,
  tone = 'primary',
  cancelLabel,
  confirmLabel,
  description,
  heading
} = defineProps<{
  heading: string
  description?: string
  cancelLabel: string
  confirmLabel: string
  /** `danger` paints the confirm button red; a warning still confirms in the accent. */
  tone?: Tone
  confirmDisabled?: boolean
  confirmLoading?: boolean
}>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const open = defineModel<boolean>('open', { default: false })

const CONFIRM_COLOR: Record<Tone, AppButtonColor> = {
  neutral: 'neutral',
  primary: 'primary',
  warning: 'primary',
  danger: 'error'
}
</script>

<template>
  <AppAlertDialogRoot v-model:open="open">
    <div class="border-b border-border px-4 py-3">
      <AlertDialogTitle class="text-sm font-semibold text-surface">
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
        <AppButton color="neutral" variant="ghost" @click="emit('cancel')">
          {{ cancelLabel }}
        </AppButton>
      </AlertDialogCancel>
      <AlertDialogAction as-child>
        <AppButton
          :color="CONFIRM_COLOR[tone]"
          variant="solid"
          :disabled="confirmDisabled"
          :loading="confirmLoading"
          @click="emit('confirm')"
        >
          {{ confirmLabel }}
        </AppButton>
      </AlertDialogAction>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
