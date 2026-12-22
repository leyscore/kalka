import { computed, onMounted, ref, shallowRef, watch } from 'vue'

import { dictationChoice } from '@/app/ai/dictation/choice'
import { speechDownload, startSpeechDownload } from '@/app/ai/dictation/download'
import { transcriptionConnection } from '@/app/ai/dictation/engine'
import { downloaded, localSpeech, localSpeechSupported } from '@/app/ai/dictation/local/state'
import { speechKeySaved, type KeyedSpeechService } from '@/app/ai/dictation/services/keys'
import {
  prepareSystemSpeech,
  refreshComputerSpeech,
  type ComputerSpeech,
  type SpeechModelID
} from '@/app/ai/dictation/system'
import { SPEECH_SERVICES, type SpeechService } from '@/app/settings/preferences/choices'

export const SPEECH_SERVICE_NAMES: Record<SpeechService, string> = {
  openai: 'OpenAI',
  elevenlabs: 'ElevenLabs',
  groq: 'Groq'
}

/** Settings › Dictation: what this computer can do by itself, the services, and which is used. */
export function useDictationSettings(language: () => string) {
  const computer = shallowRef<ComputerSpeech | null>(null)
  const keys = ref<Record<KeyedSpeechService, boolean>>({ elevenlabs: false, groq: false })
  const preparingSystem = ref(false)
  /** The last download, of macOS's model or of the browser's own, that did not arrive. */
  const failed = ref(false)

  async function lookAtComputer(): Promise<void> {
    computer.value = await refreshComputerSpeech(language())
  }
  async function lookAtKeys(): Promise<void> {
    const [elevenlabs, groq] = await Promise.all([
      speechKeySaved('elevenlabs'),
      speechKeySaved('groq')
    ])
    keys.value = { elevenlabs, groq }
  }
  onMounted(() => Promise.all([lookAtComputer(), lookAtKeys()]))
  watch(
    () => speechDownload.value?.status,
    (status) => {
      if (status === 'done') void lookAtComputer()
    }
  )

  const services = computed(() =>
    SPEECH_SERVICES.map((id) => ({
      id,
      name: SPEECH_SERVICE_NAMES[id],
      connected: id === 'openai' ? transcriptionConnection() !== null : keys.value[id]
    }))
  )

  async function prepareSystem(): Promise<void> {
    preparingSystem.value = true
    failed.value = false
    try {
      await prepareSystemSpeech(language())
    } catch {
      failed.value = true
    } finally {
      preparingSystem.value = false
      await lookAtComputer()
    }
  }

  async function prepareLocal(): Promise<void> {
    failed.value = false
    const { prepareLocalSpeech } = await import('@/app/ai/dictation/local/model')
    await prepareLocalSpeech().catch(() => (failed.value = true))
  }

  return {
    computer,
    services,
    failed,
    preparingSystem,
    /** The model Kalka runs by itself, where the desktop app has no better one to offer. */
    local: computed(() => {
      const found = computer.value
      const better = !found || found.system.available || found.installed || found.catalog.length > 0
      return better || !localSpeechSupported()
        ? null
        : { ready: downloaded.value, arriving: localSpeech.status === 'downloading' }
    }),
    /** A service whose account is gone leaves dictation on its own, as the engine does. */
    choice: computed({
      get: () => {
        const service = services.value.find(({ id }) => id === dictationChoice.value)
        return service && !service.connected ? 'auto' : dictationChoice.value
      },
      set: (engine) => (dictationChoice.value = engine)
    }),
    lookAtKeys,
    prepareSystem,
    prepareLocal,
    download: (id: SpeechModelID) => startSpeechDownload(id, language())
  }
}
