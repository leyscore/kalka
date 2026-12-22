<script setup lang="ts">
import { computed, ref } from 'vue'

import { useAIMessages, useDictationMessages, useI18n } from '@kalka/vue'

import { dictationLevel } from '@/app/ai/dictation/level'
import type { DictationFailure } from '@/app/ai/dictation/types'
import { useDictation } from '@/app/ai/dictation/use'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { dictationSettings } from '@/theme/settings/dictation'

/** Speaks a sentence through the engine in use and shows what came of it, sent nowhere else. */
const { locale } = useI18n()
const t = useDictationMessages()
const ai = useAIMessages()
const ui = dictationSettings()

const heard = ref('')
const problem = ref<DictationFailure | 'unavailable' | null>(null)
const dictation = useDictation({
  lang: () => navigator.language || locale.value,
  onText: (text) => (heard.value = text),
  onEnd: (text) => (heard.value = text),
  onError: (failure) => (problem.value = failure)
})
const { active, state } = dictation

function toggle() {
  if (!active.value) {
    heard.value = ''
    problem.value = null
  }
  dictation.toggle()
}

const doing = computed(() => {
  if (state.value === 'listening') return t.value.listening
  if (state.value === 'transcribing') return ai.value.dictationTranscribing
  return state.value === 'preparing' ? ai.value.dictationModelLoading : t.value.testHint
})
const reason = computed(() => {
  const { value } = ai
  const reasons: Record<DictationFailure | 'unavailable', string> = {
    denied: value.dictationDenied,
    failed: value.dictationFailed,
    key: value.dictationKeyRefused,
    model: value.dictationModelFailed,
    'no-speech': value.dictationNoSpeech,
    unavailable: value.dictationUnavailable
  }
  return problem.value && reasons[problem.value]
})
/** The last readings, tall enough to show even in silence. */
const wave = computed(() => dictationLevel.levels.slice(-5).map((level) => 25 + level * 75))
</script>

<template>
  <SettingsRow :label="t.test" :description="doing">
    <AppButton
      variant="outline"
      :aria-pressed="active"
      :disabled="state === 'transcribing'"
      data-test-id="settings-dictation-try"
      @click="toggle"
    >
      <span v-if="state === 'listening'" :class="ui.wave()" aria-hidden="true">
        <span
          v-for="(height, index) in wave"
          :key="index"
          :class="ui.waveBar()"
          :style="{ height: `${height}%` }"
        />
      </span>
      <icon-hugeicons-mic-01 v-else class="size-3.5" aria-hidden="true" />
      {{ active ? t.stop : t.speak }}
    </AppButton>
  </SettingsRow>
  <AppAlert v-if="reason" tone="warning" :heading="reason" />
  <p v-else-if="heard" :class="ui.heard()" role="status" data-test-id="settings-dictation-heard">
    <span :class="ui.heardTitle()">{{ t.heard }}</span>
    {{ heard }}
  </p>
</template>
