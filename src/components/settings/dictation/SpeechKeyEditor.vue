<script setup lang="ts">
import { computed } from 'vue'

import { useCredentialMessages, useDictationMessages } from '@kalka/vue'

import type { KeyedSpeechService } from '@/app/ai/dictation/services/keys'
import { useSpeechKeyEditor } from '@/app/ai/dictation/settings/key-editor'
import { SPEECH_SERVICE_NAMES } from '@/app/ai/dictation/settings/use'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import SettingsForm from '@/components/settings/form/SettingsForm.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'

/** The key of one speech service. */
const { service } = defineProps<{ service: KeyedSpeechService }>()
const emit = defineEmits<{ done: [] }>()
const t = useDictationMessages()
const credentials = useCredentialMessages()

const editor = useSpeechKeyEditor(service)
const { busy, dirty, failed, key, saved } = editor
useSettingsFormGuard({ dirty, busy, cancel: () => emit('done') })

const KEY_PAGES: Record<KeyedSpeechService, string> = {
  elevenlabs: 'https://elevenlabs.io/app/settings/api-keys',
  groq: 'https://console.groq.com/keys'
}
const name = computed(() => SPEECH_SERVICE_NAMES[service])

async function save(): Promise<void> {
  if (await editor.save()) emit('done')
}
</script>

<template>
  <SettingsForm :busy="busy" @save="save" @cancel="emit('done')">
    <SettingsSection>
      <template #title>{{ name }}</template>
      <template #description>{{ t.serviceHint({ service: name }) }}</template>
      <SettingsKeyField
        v-model="key"
        :label="credentials.apiKey"
        :saved="saved"
        :hint="t.keyUse({ service: name })"
        :key-u-r-l="KEY_PAGES[service]"
        :error="failed ? t.keyFailed : undefined"
        @clear="editor.clear"
      />
    </SettingsSection>
  </SettingsForm>
</template>
