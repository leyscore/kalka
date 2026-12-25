<script setup lang="ts">
import { computed, ref } from 'vue'

import { useMediaMessages, useSettingsMessages } from '@kalka/vue'

import { isAIToolEnabled } from '@/app/ai/tools/catalog'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { chosenSVGModel, svgModelOf } from '@/app/editor/generate-svg/models'
import { chosenVectorizer } from '@/app/editor/vectorize'
import { pexelsKeyStatus, unsplashKeyStatus } from '@/app/settings/credentials/media'
import type { MediaSettingsService } from '@/app/settings/media/use'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { settingsFill, settingsParts } from '@/theme/settings/layout'

import MediaCredentialEditor from './MediaCredentialEditor.vue'

/** Settings › Images: the photo libraries, what the agent may look up, and what draws SVGs. */
const media = useMediaMessages()
const settings = useSettingsMessages()
const editing = ref<MediaSettingsService | null>(null)
const edit = (service: MediaSettingsService | null) => (editing.value = service)

const libraries = [
  { id: 'pexels', name: 'Pexels', status: pexelsKeyStatus },
  { id: 'unsplash', name: 'Unsplash', status: unsplashKeyStatus }
] as const
const rows = computed(() =>
  libraries.map(({ id, name, status }) => ({
    id,
    name,
    status: status.value === 'configured' ? settings.value.configured : settings.value.notConfigured
  }))
)
const vectorizer = computed(() => drawingServiceOf(chosenVectorizer.value).name)
const svgModel = computed(() => svgModelOf(chosenSVGModel.value).name)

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
    <MediaCredentialEditor v-if="editing" :key="editing" :service="editing" @done="edit(null)" />
    <SettingsPage v-else>
      <div :class="settingsParts()">
        <SettingsSection :heading="settings.media">
          <AppActionRow v-for="row in rows" :key="row.id" @click="edit(row.id)">
            {{ row.name }}
            <template #description>{{ row.status }}</template>
            <template #trailing>
              {{ settings.edit }}
              <icon-hugeicons-chevron-right class="size-3.5" />
            </template>
          </AppActionRow>
          <SettingsGroup>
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
        </SettingsSection>

        <SettingsSection
          :heading="media.svgGeneration"
          :description="media.svgGenerationDescription"
        >
          <AppActionRow data-generate-svg-settings @click="edit('generate')">
            {{ svgModel }}
            <template #trailing>
              {{ settings.edit }}
              <icon-hugeicons-chevron-right class="size-3.5" />
            </template>
          </AppActionRow>
        </SettingsSection>

        <SettingsSection
          :heading="media.vectorization"
          :description="media.vectorizationDescription"
        >
          <AppActionRow data-vectorize-settings @click="edit('vectorize')">
            {{ vectorizer }}
            <template #trailing>
              {{ settings.edit }}
              <icon-hugeicons-chevron-right class="size-3.5" />
            </template>
          </AppActionRow>
        </SettingsSection>
      </div>
    </SettingsPage>
  </div>
</template>
