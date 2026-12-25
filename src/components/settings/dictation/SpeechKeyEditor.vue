<script setup lang="ts">
import { computed } from 'vue'

import { useCredentialMessages, useDictationMessages } from '@kalka/vue'

import type { KeyedSpeechService } from '@/app/ai/dictation/services/keys'
import { useSpeechKeyEditor } from '@/app/ai/dictation/settings/key-editor'
import { SPEECH_SERVICE_NAMES } from '@/app/ai/dictation/settings/use'
import SettingsKeyDialog from '@/components/settings/form/SettingsKeyDialog.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'

/** The key of one speech service. */
const { service } = defineProps<{ service: KeyedSpeechService }>()
const emit = defineEmits<{ done: [] }>()
const t = useDictationMessages()
const credentials = useCredentialMessages()

const editor = useSpeechKeyEditor(service)
const { busy, dirty, failed, key, saved } = editor

const KEY_PAGES: Record<KeyedSpeechService, string> = {
  elevenlabs: 'https://elevenlabs.io/app/settings/api-keys',
  groq: 'https://console.groq.com/keys'
}
const name = computed(() => SPEECH_SERVICE_NAMES[service])
</script>

<template>
  <SettingsKeyDialog
    :heading="name"
    :description="t.serviceHint({ service: name })"
    :busy="busy"
    :dirty="dirty"
    :save="editor.save"
    @done="emit('done')"
  >
    <SettingsKeyField
      v-model="key"
      :label="credentials.apiKey"
      :saved="saved"
      :hint="t.keyUse({ service: name })"
      :key-u-r-l="KEY_PAGES[service]"
      :error="failed ? t.keyFailed : undefined"
      @clear="editor.clear"
    />
  </SettingsKeyDialog>
</template>
