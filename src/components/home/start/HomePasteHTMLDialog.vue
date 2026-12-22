<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { startWithHTML } from '@/app/home/start'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'

import HomeStartDialog from './HomeStartDialog.vue'
import { useStartDialog } from './useStartDialog'

const EXAMPLE = '<section class="hero">…</section>'

const open = defineModel<boolean>('open', { default: false })
const { welcome } = useI18n()
const { input, problem, submit } = useStartDialog(open, (html) =>
  startWithHTML(html, welcome.value.pasteHTML)
)
</script>

<template>
  <HomeStartDialog
    v-model:open="open"
    size="md"
    :heading="welcome.pasteHTML"
    :hint="welcome.pasteHTMLHint"
    :action="welcome.importAction"
    :ready="input.trim() !== ''"
    :problem="problem"
    @submit="submit"
  >
    <AppTextarea
      v-model="input"
      class="font-mono text-[11px]"
      :rows="12"
      :placeholder="EXAMPLE"
      :aria-label="welcome.pasteHTML"
    />
  </HomeStartDialog>
</template>
