<script setup lang="ts">
import { useCommonMessages } from '@kalka/vue'

import AppConfirmationDialog from './AppConfirmationDialog.vue'

/** Asks before deleting something for good, in the same words as the button that says yes. */
const { action, description } = defineProps<{
  /** What happens, such as Delete model: the question's title and its button. */
  action: string
  /** What is lost with it. */
  description: string
}>()
const emit = defineEmits<{ confirm: [] }>()
const open = defineModel<boolean>('open', { required: true })
const common = useCommonMessages()
</script>

<template>
  <AppConfirmationDialog
    v-model:open="open"
    tone="danger"
    :cancel-label="common.cancel"
    v-bind="{ description, heading: action, confirmLabel: action }"
    @confirm="emit('confirm')"
  />
</template>
