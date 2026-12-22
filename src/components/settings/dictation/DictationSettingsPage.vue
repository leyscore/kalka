<script setup lang="ts">
import { computed, ref } from 'vue'

import { useDictationMessages, useI18n } from '@kalka/vue'

import type { KeyedSpeechService } from '@/app/ai/dictation/services/keys'
import { SPEECH_SERVICE_NAMES, useDictationSettings } from '@/app/ai/dictation/settings/use'
import { openSettings } from '@/app/settings/open'
import type { DictationChoice, SpeechService } from '@/app/settings/preferences/choices'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { settingsFill, settingsParts } from '@/theme/settings/layout'

import DictationComputer from './DictationComputer.vue'
import DictationServices from './DictationServices.vue'
import DictationTry from './DictationTry.vue'
import SpeechKeyEditor from './SpeechKeyEditor.vue'

/** Settings › Dictation: which engine listens, a sentence to try it, and how to get others. */
const { locale } = useI18n()
const t = useDictationMessages()
const settings = useDictationSettings(() => navigator.language || locale.value)
const { choice, services } = settings
const menu = { trigger: 'w-full sm:w-auto sm:max-w-64' }

const engines = computed<{ value: DictationChoice; label: string }[]>(() => [
  { value: 'auto', label: t.value.auto },
  { value: 'computer', label: t.value.computerOnly },
  ...services.value
    .filter(({ connected }) => connected)
    .map(({ id, name }) => ({ value: id, label: name }))
])
const about = computed(() => {
  if (choice.value === 'auto') return t.value.autoHint
  if (choice.value === 'computer') return t.value.computerOnlyHint
  return t.value.serviceHint({ service: SPEECH_SERVICE_NAMES[choice.value] })
})

const editing = ref<KeyedSpeechService | null>(null)
function edit(service: SpeechService) {
  // Its key belongs to the models.
  if (service === 'openai') openSettings('ai')
  else editing.value = service
}
function edited() {
  editing.value = null
  void settings.lookAtKeys()
}
</script>

<template>
  <div :class="settingsFill" data-test-id="settings-dictation-panel">
    <SpeechKeyEditor v-if="editing" :key="editing" :service="editing" @done="edited" />
    <SettingsPage v-else>
      <div :class="settingsParts()">
        <SettingsSection>
          <template #title>{{ t.engine }}</template>
          <template #description>{{ t.engineDescription }}</template>
          <SettingsGroup>
            <SettingsRow stacked :label="t.engineUsed" :description="about">
              <AppSelect
                v-model="choice"
                data-test-id="settings-dictation-engine"
                :label="t.engineUsed"
                :options="engines"
                :ui="menu"
              />
            </SettingsRow>
            <DictationTry />
          </SettingsGroup>
        </SettingsSection>
        <SettingsSection>
          <template #title>{{ t.computer }}</template>
          <template #description>{{ t.computerDescription }}</template>
          <DictationComputer :settings="settings" />
        </SettingsSection>
        <SettingsSection>
          <template #title>{{ t.account }}</template>
          <template #description>{{ t.accountDescription }}</template>
          <DictationServices :services="services" @edit="edit" />
        </SettingsSection>
      </div>
    </SettingsPage>
  </div>
</template>
