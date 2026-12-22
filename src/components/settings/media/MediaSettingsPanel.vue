<script setup lang="ts">
import { computed, ref } from 'vue'

import { useMediaMessages, useSettingsMessages } from '@kalka/vue'

import { isAIToolEnabled } from '@/app/ai/tools/catalog'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { vectorizeProviderID, VECTORIZE_PROVIDER_DEFINITIONS } from '@/app/editor/vectorize'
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

/** Settings › Images: the photo libraries, what the agent may look up, and vectorization. */
const media = useMediaMessages()
const settings = useSettingsMessages()
const editing = ref<MediaSettingsService | null>(null)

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
const vectorizer = computed(
  () => VECTORIZE_PROVIDER_DEFINITIONS.find(({ id }) => id === vectorizeProviderID.value)?.name
)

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
    <MediaCredentialEditor
      v-if="editing"
      :key="editing"
      :service="editing"
      @done="editing = null"
    />
    <SettingsPage v-else>
      <div :class="settingsParts()">
        <SettingsSection>
          <template #title>{{ settings.media }}</template>
          <AppActionRow v-for="row in rows" :key="row.id" @click="editing = row.id">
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

        <SettingsSection>
          <template #title>{{ media.vectorization }}</template>
          <template #description>{{ media.vectorizationDescription }}</template>
          <AppActionRow data-vectorize-settings @click="editing = 'vectorize'">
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
