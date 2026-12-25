<script setup lang="ts">
import { computed } from 'vue'

import { useCommonMessages, useMediaMessages } from '@kalka/vue'

import { generateDialog } from '@/app/editor/generate/dialog'
import { AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'

import GenerateForm from './GenerateForm.vue'

/** Asks what to draw and with which model; the drawing then comes to the canvas by itself. */
const media = useMediaMessages()
const common = useCommonMessages()
const { open, kind } = generateDialog
const heading = computed(() =>
  kind.value === 'svg' ? media.value.generateSVG : media.value.generateImage
)
</script>

<template>
  <AppDialogRoot v-model:open="open" size="sm">
    <AppDialogHeader :heading="heading" :close-label="common.close" />
    <GenerateForm :key="kind" :kind="kind" />
  </AppDialogRoot>
</template>
