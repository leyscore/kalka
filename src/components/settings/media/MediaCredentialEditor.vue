<script setup lang="ts">
import { computed } from 'vue'

import { useCredentialMessages, useMediaMessages, useSettingsMessages } from '@kalka/vue'

import { useMediaSettingsEditor, type MediaSettingsService } from '@/app/settings/media/use'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import SettingsForm from '@/components/settings/form/SettingsForm.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { settingsFields } from '@/theme/settings/form'

/** The key of one image service: a photo library, or whichever service or model draws. */
const { service } = defineProps<{ service: MediaSettingsService }>()
const emit = defineEmits<{ done: [] }>()
const credentials = useCredentialMessages()
const media = useMediaMessages()
const settings = useSettingsMessages()

const editor = useMediaSettingsEditor(service)
const { key, keyStatus, error, dirty, busy, drawing } = editor
const choice = drawing?.choice
useSettingsFormGuard({ dirty, busy, cancel: () => emit('done') })

/** What the person picks: a service to vectorize, a model to generate. */
const drawingWords = computed(() => {
  const { vectorization, vectorizeProvider, svgGeneration, imageGeneration, model } = media.value
  if (service === 'vectorize') return { title: vectorization, choice: vectorizeProvider }
  return { title: service === 'svg' ? svgGeneration : imageGeneration, choice: model }
})

const about = computed(() => {
  const { apiKey, accessKey } = credentials.value
  if (service === 'pexels') {
    return { title: 'Pexels', key: apiKey, url: 'https://www.pexels.com/api/' }
  }
  if (service === 'unsplash') {
    return { title: 'Unsplash', key: accessKey, url: 'https://unsplash.com/oauth/applications' }
  }
  const provider = drawing?.provider.value
  return {
    title: drawingWords.value.title,
    key: apiKey,
    url: provider?.keyURL,
    example: provider?.keyPlaceholder
  }
})

async function save(): Promise<void> {
  if (await editor.save()) emit('done')
}
</script>

<template>
  <SettingsForm :busy="busy" @save="save" @cancel="emit('done')">
    <SettingsSection class="gap-5" :heading="about.title">
      <fieldset :disabled="busy" :class="settingsFields({ gap: 'column' })">
        <label v-if="drawing && choice" :class="settingsFields({ gap: 'label' })">
          {{ drawingWords.choice }}
          <AppSelect
            v-model="choice"
            :options="drawing.options"
            :label="drawingWords.choice"
            :disabled="busy"
          />
        </label>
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
