<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

/** The frame of a dialog that starts a document: a field in the slot, then why it failed. */
const { heading, hint, action, problem, ready, size } = defineProps<{
  heading: string
  hint: string
  /** The word on the button that starts the document. */
  action: string
  problem: string | null
  /** Whether there is something to start from. */
  ready: boolean
  size: 'sm' | 'md'
}>()
const emit = defineEmits<{ submit: [] }>()
const open = defineModel<boolean>('open', { required: true })
defineSlots<{ default: () => unknown }>()
const { common, welcome } = useI18n()
</script>

<template>
  <AppDialogRoot v-model:open="open" :size="size">
    <AppDialogHeader :heading="heading" :description="hint" :close-label="common.close" />
    <AppDialogBody>
      <slot />
      <AppAlert v-if="problem" class="mt-3" tone="error" :heading="problem" />
    </AppDialogBody>
    <AppDialogFooter>
      <AppButton size="md" @click="open = false">{{ welcome.cancel }}</AppButton>
      <AppButton
        size="md"
        variant="solid"
        color="primary"
        :disabled="!ready"
        @click="emit('submit')"
      >
        {{ action }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
