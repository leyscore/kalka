<script setup lang="ts">
import { useCommonMessages, useMediaMessages } from '@kalka/vue'

import { generateSVGDialog } from '@/app/editor/generate-svg/dialog'
import { AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'

import GenerateSVGForm from './GenerateSVGForm.vue'

/** Asks what to draw and with which model; the drawing then comes to the canvas by itself. */
const media = useMediaMessages()
const common = useCommonMessages()
const { open } = generateSVGDialog
</script>

<template>
  <AppDialogRoot v-model:open="open" size="sm">
    <AppDialogHeader :heading="media.generateSVG" :close-label="common.close" />
    <GenerateSVGForm />
  </AppDialogRoot>
</template>
