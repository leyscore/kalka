<script setup lang="ts">
import { DialogClose } from 'reka-ui'

import { useCommonMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import type { AppButtonSize, AppButtonVariant } from '@/theme/button/button'

/**
 * The pair a form's dialog ends with: Cancel, which closes it, then what the form is for. It goes
 * in the button row; attributes such as a test id go to the main button.
 */
defineOptions({ inheritAttrs: false })
const { size = 'md', cancelVariant = 'ghost' } = defineProps<{
  /** The word on the main button, such as Apply. */
  action: string
  /** The form is not ready to be sent. */
  disabled?: boolean
  /** The form is being sent. */
  busy?: boolean
  size?: AppButtonSize
  cancelVariant?: AppButtonVariant
}>()
const emit = defineEmits<{ confirm: [] }>()
const common = useCommonMessages()
</script>

<template>
  <DialogClose as-child>
    <AppButton :size="size" :variant="cancelVariant">{{ common.cancel }}</AppButton>
  </DialogClose>
  <AppButton
    v-bind="$attrs"
    :size="size"
    color="primary"
    variant="solid"
    :disabled="disabled"
    :loading="busy"
    @click="emit('confirm')"
  >
    {{ action }}
  </AppButton>
</template>
