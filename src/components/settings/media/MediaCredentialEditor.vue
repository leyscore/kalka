<script setup lang="ts">
import { computed } from 'vue'

import { useCredentialMessages, useSettingsMessages } from '@kalka/vue'

import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { useMediaKeyEditor, type MediaKeyService } from '@/app/settings/media/use'
import SettingsKeyDialog from '@/components/settings/form/SettingsKeyDialog.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'

/** The key of one image service: a photo library, or one that draws. */
const { service, description } = defineProps<{
  service: MediaKeyService
  /** Why it is asked for, when the person did not come for it. */
  description?: string
}>()
const emit = defineEmits<{ done: [] }>()
const credentials = useCredentialMessages()
const settings = useSettingsMessages()

const editor = useMediaKeyEditor(service)
const { key, keyStatus, error, dirty, busy } = editor

const about = computed(() => {
  const { apiKey, accessKey } = credentials.value
  if (service === 'pexels') {
    return { title: 'Pexels', key: apiKey, url: 'https://www.pexels.com/api/' }
  }
  if (service === 'unsplash') {
    return { title: 'Unsplash', key: accessKey, url: 'https://unsplash.com/oauth/applications' }
  }
  const { name, keyURL, keyPlaceholder } = drawingServiceOf(service)
  return { title: name, key: apiKey, url: keyURL, example: keyPlaceholder }
})
</script>

<template>
  <SettingsKeyDialog
    :heading="about.title"
    :description="description"
    :busy="busy"
    :dirty="dirty"
    :save="editor.save"
    @done="emit('done')"
  >
    <SettingsKeyField
      v-model="key"
      :label="about.key"
      :saved="keyStatus === 'configured'"
      :hint="description ? undefined : settings.optionalCredentialHint"
      :placeholder="about.example ?? ''"
      :key-u-r-l="about.url"
      @clear="editor.clearCredential"
    />
    <template #feedback><SettingsSaveFeedback :error="error" /></template>
  </SettingsKeyDialog>
</template>
