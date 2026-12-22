<script setup lang="ts">
import { useCommonMessages, useDictationMessages, useSettingsMessages } from '@kalka/vue'

import type { SpeechService } from '@/app/settings/preferences/choices'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { dictationSettings } from '@/theme/settings/dictation'

import DictationReady from './DictationReady.vue'

/** The services that transcribe with the person's own account. */
const { services } = defineProps<{
  services: readonly { id: SpeechService; name: string; connected: boolean }[]
}>()
const emit = defineEmits<{ edit: [service: SpeechService] }>()
const t = useDictationMessages()
const common = useCommonMessages()
const words = useSettingsMessages()
const ui = dictationSettings()
</script>

<template>
  <SettingsGroup data-test-id="settings-dictation-services">
    <div v-for="{ connected, id, name } in services" :key="id" :class="ui.service()">
      <span :class="ui.mark()"><ProviderLogo :provider="id" /></span>
      <div :class="ui.words()">
        <span :class="ui.name()">{{ name }}</span>
        <span :class="ui.hint()">{{ id === 'openai' ? t.openAIHint : t.keyHint }}</span>
      </div>
      <div :class="ui.controls()">
        <DictationReady v-if="connected">{{ t.connected }}</DictationReady>
        <AppButton
          variant="outline"
          :aria-label="`${connected ? words.edit : common.connect}: ${name}`"
          @click="emit('edit', id)"
        >
          {{ connected ? words.edit : common.connect }}
        </AppButton>
      </div>
    </div>
  </SettingsGroup>
</template>
