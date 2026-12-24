<script setup lang="ts">
import { watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { parseDocumentURL, startFromURL } from '@/app/home/start'
import AppInput from '@/components/ui/input/AppInput.vue'

import HomeStartDialog from './HomeStartDialog.vue'
import { linkProblem } from './link-problem'
import { useStartDialog } from './useStartDialog'

const open = defineModel<boolean>('open', { default: false })
const { welcome } = useI18n()

async function openLink(link: string): Promise<void> {
  const url = parseDocumentURL(link)
  if (!url) throw new Error(welcome.value.invalidURL)
  await startFromURL(url)
}

const { input, problem, submit } = useStartDialog(open, openLink, (failure) =>
  linkProblem(failure, welcome.value)
)
// The reason is about the link it was given; it goes as soon as the link changes.
watch(input, () => {
  problem.value = null
})
</script>

<template>
  <HomeStartDialog
    v-model:open="open"
    size="sm"
    :heading="welcome.openURL"
    :hint="welcome.openURLHint"
    :action="welcome.openAction"
    :ready="input.trim() !== ''"
    :problem="problem"
    @submit="submit"
  >
    <form @submit.prevent="submit">
      <AppInput
        v-model="input"
        type="url"
        inputmode="url"
        autocomplete="off"
        placeholder="https://"
        :aria-label="welcome.openURL"
      />
    </form>
  </HomeStartDialog>
</template>
