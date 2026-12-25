<script setup lang="ts">
import { computed, ref } from 'vue'

import { useCommonMessages, useMediaMessages, useSettingsMessages } from '@kalka/vue'

import { isAIToolEnabled } from '@/app/ai/tools/catalog'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { useDrawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import { DRAWING_SERVICE_IDS, drawingServiceOf } from '@/app/editor/drawing-services/services'
import { kindOf, type GeneratedKind } from '@/app/editor/generate/kinds'
import { chosenVectorizer, VECTORIZER_IDS } from '@/app/editor/vectorize'
import { pexelsKeyStatus, unsplashKeyStatus } from '@/app/settings/credentials/media'
import type { MediaKeyService } from '@/app/settings/media/use'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { settingsFill, settingsParts } from '@/theme/settings/layout'

import MediaCredentialEditor from './MediaCredentialEditor.vue'

/** Settings › Images: the photo libraries, what the agent may look up, and what draws. */
const media = useMediaMessages()
const common = useCommonMessages()
const settings = useSettingsMessages()
const editing = ref<MediaKeyService | null>(null)
const edit = (service: MediaKeyService | null) => (editing.value = service)

const libraries = computed(() => {
  const told = ({ value }: typeof pexelsKeyStatus) =>
    value === 'configured' ? settings.value.configured : settings.value.notConfigured
  return [
    { id: 'pexels', name: 'Pexels', status: told(pexelsKeyStatus) },
    { id: 'unsplash', name: 'Unsplash', status: told(unsplashKeyStatus) }
  ] as const
})

const origins = useDrawingKeyOrigins()
const drawingServices = computed(() =>
  DRAWING_SERVICE_IDS.map((id) => {
    const { configured, notConfigured } = settings.value
    const given = origins.value?.[id] === 'chat' ? media.value.usesChatKey : configured
    const status = origins.value?.[id] ? given : notConfigured
    return { id, name: drawingServiceOf(id).name, status }
  })
)
const keys = computed(() => [
  { heading: settings.value.media, rows: libraries.value },
  {
    heading: media.value.drawingKeys,
    description: media.value.drawingKeysDescription,
    rows: drawingServices.value
  }
])

/** What draws, for each job it can be asked. */
const modelsOf = (kind: GeneratedKind) => {
  const { id: chosen, models } = kindOf(kind).choice
  return { chosen, options: models.map(({ id, name }) => ({ value: id, label: name })) }
}
const choices = {
  image: modelsOf('image'),
  svg: modelsOf('svg'),
  vectorize: {
    chosen: chosenVectorizer,
    options: VECTORIZER_IDS.map((id) => ({ value: id, label: drawingServiceOf(id).name }))
  }
}
const drawings = computed(() => {
  const words = media.value
  return [
    { id: 'image', title: words.imageGeneration, description: words.imageGenerationDescription },
    { id: 'svg', title: words.svgGeneration, description: words.svgGenerationDescription },
    { id: 'vectorize', title: words.vectorization, description: words.vectorizationDescription }
  ] as const
})

/** Looking up references is a tool of the agent: this is the same switch as in Tool access. */
const REFERENCES = 'find_references'
const agentReferences = computed({
  get: () => isAIToolEnabled(REFERENCES, aiToolOverrides.value),
  set(allowed: boolean) {
    aiToolOverrides.value = { ...aiToolOverrides.value, [REFERENCES]: allowed }
  }
})
</script>

<template>
  <div :class="settingsFill" data-test-id="settings-media-panel">
    <SettingsPage>
      <div :class="settingsParts()">
        <SettingsSection
          v-for="group in keys"
          :key="group.heading"
          :heading="group.heading"
          :description="group.description"
        >
          <AppActionRow
            v-for="row in group.rows"
            :key="row.id"
            :data-media-key="row.id"
            @click="edit(row.id)"
          >
            {{ row.name }}
            <template #description>{{ row.status }}</template>
            <template #trailing>
              {{ row.status === settings.notConfigured ? common.connect : settings.edit }}
            </template>
          </AppActionRow>
        </SettingsSection>

        <SettingsGroup>
          <SettingsRow
            v-for="{ id, title, description } in drawings"
            :key="id"
            stacked
            :label="title"
            :description="description"
          >
            <AppSelect
              v-model="choices[id].chosen.value"
              :label="title"
              :options="choices[id].options"
              :ui="{ trigger: 'w-full sm:w-auto sm:max-w-64' }"
              :data-drawing-settings="id"
            />
          </SettingsRow>
          <SettingsRow
            :label="media.agentReferences"
            :description="media.agentReferencesDescription"
          >
            <AppSwitch
              v-model="agentReferences"
              :label="media.agentReferences"
              data-test-id="settings-agent-references"
            />
          </SettingsRow>
        </SettingsGroup>
      </div>
    </SettingsPage>
    <MediaCredentialEditor v-if="editing" :key="editing" :service="editing" @done="edit(null)" />
  </div>
</template>
