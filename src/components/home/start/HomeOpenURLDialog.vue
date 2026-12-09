<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { parseDocumentURL, startFromURL } from '@/app/home/start'
import {
  RemoteFileNotPageError,
  RemoteFileStatusError,
  RemoteFileUnreachableError
} from '@/app/shell/menu/files'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { IS_TAURI } from '@/constants'

const open = defineModel<boolean>('open', { default: false })
const { welcome, common } = useI18n()
const text = ref('')
const error = ref<string | null>(null)
const url = computed(() => parseDocumentURL(text.value))
// An error is about the link it was given; editing the link clears it.
watch(text, () => {
  error.value = null
})

/** What went wrong, in words: the browser's own network error says only "Failed to fetch". */
function describeFailure(failure: unknown): string {
  if (failure instanceof RemoteFileStatusError)
    return welcome.value.openURLStatus({ status: String(failure.status) })
  if (failure instanceof RemoteFileNotPageError) return welcome.value.openURLNotPage
  // The desktop app reads any page, so there the link itself could not be reached; so too when
  // the web app's page reader found the site silent.
  if (failure instanceof RemoteFileUnreachableError)
    return IS_TAURI || failure.reachable === false
      ? welcome.value.openURLNotReached
      : welcome.value.openURLUnreachable
  return failure instanceof Error ? failure.message : String(failure)
}

async function submit(): Promise<void> {
  error.value = null
  if (!url.value) {
    error.value = welcome.value.invalidURL
    return
  }
  try {
    await startFromURL(url.value)
    open.value = false
    text.value = ''
  } catch (failure) {
    error.value = describeFailure(failure)
  }
}
</script>

<template>
  <AppDialogRoot v-model:open="open" size="sm">
    <AppDialogHeader
      :heading="welcome.openURL"
      :description="welcome.openURLHint"
      :close-label="common.close"
    />
    <AppDialogBody>
      <form @submit.prevent="submit">
        <AppInput
          v-model="text"
          type="url"
          inputmode="url"
          autocomplete="off"
          placeholder="https://"
          :aria-label="welcome.openURL"
        />
      </form>
      <AppAlert v-if="error" tone="error" :heading="error" class="mt-3" />
    </AppDialogBody>
    <AppDialogFooter>
      <AppButton size="md" @click="open = false">{{ welcome.cancel }}</AppButton>
      <AppButton size="md" color="primary" variant="solid" :disabled="!text.trim()" @click="submit">
        {{ welcome.openAction }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
