<script setup lang="ts">
import { AppAlertDialogFooter, AppAlertDialogRoot, AppDialogHeader } from '@/components/ui/dialog'

/** Asks before an editor's work is lost: the way back comes first, then the slot's own answer. */
const { heading, description, back } = defineProps<{
  heading: string
  description: string
  /** Says that nothing happens, on the button that closes the question. */
  back: string
}>()
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <AppAlertDialogRoot v-model:open="open">
    <AppDialogHeader v-bind="{ heading, description }" :show-close="false" />
    <AppAlertDialogFooter :back="back"><slot /></AppAlertDialogFooter>
  </AppAlertDialogRoot>
</template>
