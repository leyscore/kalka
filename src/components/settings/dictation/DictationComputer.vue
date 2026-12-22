<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages, useCommonMessages, useDictationMessages } from '@kalka/vue'

import { downloadedShare, speechDownload } from '@/app/ai/dictation/download'
import { localSpeech } from '@/app/ai/dictation/local/state'
import type { useDictationSettings } from '@/app/ai/dictation/settings/use'
import { cancelSpeechDownload, type SpeechModelID } from '@/app/ai/dictation/system'
import { useSpeechModelWords } from '@/components/dictation/models'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppProgress from '@/components/ui/feedback/AppProgress.vue'
import { dictationSettings } from '@/theme/settings/dictation'

import DictationReady from './DictationReady.vue'

/** What transcribes without leaving this computer: already here, or one download away. */
const { settings } = defineProps<{ settings: ReturnType<typeof useDictationSettings> }>()
const t = useDictationMessages()
const ai = useAIMessages()
const common = useCommonMessages()
const words = useSpeechModelWords()
const ui = dictationSettings()

const here = computed(() => settings.computer.value)
const local = computed(() => settings.local.value)
/** Another app's model; Kalka's own show among the ones it offers. */
const borrowed = computed(() => {
  const installed = here.value?.installed
  return installed && installed.app !== 'Kalka' ? installed : null
})
const running = computed(() =>
  speechDownload.value?.status === 'downloading' ? speechDownload.value : null
)
const models = computed(() =>
  (here.value?.catalog ?? []).map((id) => {
    const { hint, name, size } = words.value(id)
    return {
      id,
      name,
      hint: t.value.modelHint({ strength: hint, size }),
      ready: here.value?.downloaded.includes(id) === true,
      arriving: running.value?.id === id ? downloadedShare(running.value) : null
    }
  })
)
const nothing = computed(
  () => !local.value && !here.value?.system.available && !borrowed.value && !models.value.length
)
const failed = computed(() => settings.failed.value || speechDownload.value?.status === 'failed')

const downloadLabel = (name: string) => `${common.value.download}: ${name}`
const fetchModel = (id: SpeechModelID) => void settings.download(id)
</script>

<template>
  <SettingsGroup data-test-id="settings-dictation-computer">
    <SettingsRow v-if="here?.system.available" :label="t.system" :description="t.systemHint">
      <DictationReady v-if="here.system.installed">{{ t.ready }}</DictationReady>
      <AppButton
        v-else
        variant="outline"
        :aria-label="downloadLabel(t.system)"
        :loading="settings.preparingSystem.value"
        @click="settings.prepareSystem"
      >
        {{ common.download }}
      </AppButton>
    </SettingsRow>
    <SettingsRow
      v-if="borrowed"
      :label="borrowed.app"
      :description="t.installedHint({ model: borrowed.model })"
    >
      <DictationReady>{{ t.ready }}</DictationReady>
    </SettingsRow>
    <SettingsRow
      v-for="model in models"
      :key="model.id"
      :label="model.name"
      :description="model.hint"
    >
      <DictationReady v-if="model.ready">{{ t.ready }}</DictationReady>
      <div v-else-if="model.arriving !== null" :class="ui.arriving()">
        <AppProgress
          :class="ui.bar()"
          :amount="{ value: model.arriving, max: 1 }"
          :aria-label="model.name"
        />
        <IconButton size="sm" :label="common.cancel" @click="cancelSpeechDownload">
          <icon-hugeicons-cancel-01 class="size-3.5" />
        </IconButton>
      </div>
      <AppButton
        v-else
        variant="outline"
        :disabled="running !== null"
        :aria-label="downloadLabel(model.name)"
        @click="fetchModel(model.id)"
      >
        {{ common.download }}
      </AppButton>
    </SettingsRow>
    <SettingsRow v-if="local" label="Whisper Base" :description="t.smallHint">
      <DictationReady v-if="local.ready">{{ t.ready }}</DictationReady>
      <div v-else-if="local.arriving" :class="ui.arriving()">
        <AppProgress
          :class="ui.bar()"
          :amount="{ value: localSpeech.progress, max: 1 }"
          aria-label="Whisper Base"
        />
      </div>
      <AppButton
        v-else
        variant="outline"
        :aria-label="downloadLabel('Whisper Base')"
        @click="settings.prepareLocal"
      >
        {{ common.download }}
      </AppButton>
    </SettingsRow>
    <SettingsRow v-if="here && nothing" :label="t.nothing" />
  </SettingsGroup>
  <AppAlert v-if="failed" tone="warning" :heading="ai.dictationModelFailed" />
</template>
