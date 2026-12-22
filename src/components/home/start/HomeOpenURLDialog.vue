<script setup lang="ts">
import { watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { parseDocumentURL, startFromURL } from '@/app/home/start'
import {
  RemoteFileNotPageError,
  RemoteFileStatusError,
  RemoteFileUnreachableError
} from '@/app/shell/menu/files'
import AppInput from '@/components/ui/input/AppInput.vue'
import { IS_TAURI } from '@/constants'

import HomeStartDialog from './HomeStartDialog.vue'
import { useStartDialog } from './useStartDialog'

const open = defineModel<boolean>('open', { default: false })
const { welcome } = useI18n()

async function openLink(link: string): Promise<void> {
  const url = parseDocumentURL(link)
  if (!url) throw new Error(welcome.value.invalidURL)
  await startFromURL(url)
}

/** Why a link did not open, in words: the browser's own network error is "Failed to fetch". */
function explain(failure: unknown): string | null {
  const words = welcome.value
  if (failure instanceof RemoteFileNotPageError) return words.openURLNotPage
  if (failure instanceof RemoteFileStatusError)
    return words.openURLStatus({ status: String(failure.status) })
  if (failure instanceof RemoteFileUnreachableError) {
    // The desktop app reads any page, so there the site itself is silent; the web app knows that
    // only when its page reader found it so.
    const silent = IS_TAURI || failure.reachable === false
    return silent ? words.openURLNotReached : words.openURLUnreachable
  }
  return null
}

const { input, problem, submit } = useStartDialog(open, openLink, explain)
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
