<script setup lang="ts">
import { ref } from 'vue'

import { useDrawingMessages, useI18n } from '@kalka/vue'

import {
  DEFAULT_SIMPLIFY_TOLERANCE,
  simplifyVectorOpen,
  simplifyVectorPreview
} from '@/app/editor/vector/simplify-dialog'
import { useCommandDialog } from '@/app/editor/vector/use-command-dialog'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppInput from '@/components/ui/input/AppInput.vue'

const { common } = useI18n()
const messages = useDrawingMessages()
const strayed = ref<string | number>(DEFAULT_SIMPLIFY_TOLERANCE)

const { canApply, apply } = useCommandDialog({
  isOpen: simplifyVectorOpen,
  preview: simplifyVectorPreview,
  options: () => ({ tolerance: Number(strayed.value) }),
  isValid: ({ tolerance }) => Number.isFinite(tolerance) && tolerance > 0,
  reset: () => {
    strayed.value = DEFAULT_SIMPLIFY_TOLERANCE
  }
})
</script>

<template>
  <AppDialogRoot v-model:open="simplifyVectorOpen" size="sm">
    <AppDialogHeader :heading="messages.simplifyHeading" :close-label="common.close" />
    <AppDialogBody>
      <label class="flex items-center gap-3 text-xs text-muted">
        <span class="w-20 shrink-0">{{ messages.simplifyTolerance }}</span>
        <AppInput
          v-model="strayed"
          type="number"
          autofocus
          :aria-label="messages.simplifyTolerance"
          :step="0.5"
          :min="0.1"
          @enter="apply"
        />
      </label>
    </AppDialogBody>
    <AppDialogFooter>
      <AppButton size="md" @click="simplifyVectorOpen = false">{{ common.cancel }}</AppButton>
      <AppButton size="md" color="primary" variant="solid" :disabled="!canApply" @click="apply">
        {{ common.apply }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
