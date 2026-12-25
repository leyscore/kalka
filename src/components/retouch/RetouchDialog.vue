<script setup lang="ts">
import { useCommonMessages, useMediaMessages } from '@kalka/vue'

import { retouchDialog } from '@/app/editor/retouch/dialog'
import { AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'

import RetouchForm from './RetouchForm.vue'

/** Erases or changes what is painted on an image; the result comes to its layer by itself. */
const media = useMediaMessages()
const common = useCommonMessages()
const { open, picture } = retouchDialog
</script>

<template>
  <AppDialogRoot v-model:open="open" size="xl">
    <AppDialogHeader :heading="media.eraseOrChange" :close-label="common.close" />
    <RetouchForm v-if="picture" :picture="picture" />
  </AppDialogRoot>
</template>
