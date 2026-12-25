<script setup lang="ts">
import { computed } from 'vue'

import { useCredentialMessages, useSettingsMessages } from '@kalka/vue'

import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { useMediaKeyEditor, type MediaKeyService } from '@/app/settings/media/use'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import SettingsForm from '@/components/settings/form/SettingsForm.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import { settingsFields } from '@/theme/settings/form'

/** The key of one image service: a photo library, or one that draws. */
const { service } = defineProps<{ service: MediaKeyService }>()
const emit = defineEmits<{ done: [] }>()
const credentials = useCredentialMessages()
const settings = useSettingsMessages()

const editor = useMediaKeyEditor(service)
const { key, keyStatus, error, dirty, busy } = editor
useSettingsFormGuard({ dirty, busy, cancel: () => emit('done') })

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

async function save(): Promise<void> {
  if (await editor.save()) emit('done')
}
</script>

<template>
  <SettingsForm :busy="busy" @save="save" @cancel="emit('done')">
    <SettingsSection class="gap-5" :heading="about.title">
      <fieldset :disabled="busy" :class="settingsFields({ gap: 'column' })">
        <SettingsKeyField
          v-model="key"
          :label="about.key"
          :saved="keyStatus === 'configured'"
          :hint="settings.optionalCredentialHint"
          :placeholder="about.example ?? ''"
          :key-u-r-l="about.url"
          @clear="editor.clearCredential"
        />
      </fieldset>
      <SettingsSaveFeedback :error="error" />
    </SettingsSection>
  </SettingsForm>
</template>
