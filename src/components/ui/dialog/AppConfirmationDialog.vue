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
const props = withDefaults(
  defineProps<{
    heading: string
    description?: string
    cancelLabel: string
    confirmLabel: string
    /** `danger` paints the confirm button red; a warning still confirms in the accent. */
    tone?: Tone
    confirmDisabled?: boolean
    confirmLoading?: boolean
  }>(),
  { tone: 'primary', confirmDisabled: false, confirmLoading: false }
)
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
        {{ props.heading }}
      </AlertDialogTitle>
    </div>
    <AppDialogBody v-if="props.description">
      <AlertDialogDescription class="text-xs text-muted">
        {{ props.description }}
      </AlertDialogDescription>
    </AppDialogBody>
    <AppDialogFooter>
      <AlertDialogCancel as-child>
        <AppButton color="neutral" variant="ghost" @click="emit('cancel')">
          {{ props.cancelLabel }}
        </AppButton>
      </AlertDialogCancel>
      <AlertDialogAction as-child>
        <AppButton
          :color="CONFIRM_COLOR[props.tone]"
          variant="solid"
          :disabled="props.confirmDisabled"
          :loading="props.confirmLoading"
          @click="emit('confirm')"
        >
          {{ props.confirmLabel }}
        </AppButton>
      </AlertDialogAction>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
