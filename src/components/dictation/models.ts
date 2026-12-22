import { computed } from 'vue'

import { useWelcomeMessages } from '@kalka/vue'

import type { SpeechModelID } from '@/app/ai/dictation/system'

/** The names their makers gave them. */
export const SPEECH_MODEL_NAMES: Record<SpeechModelID, string> = {
  parakeet: 'Parakeet',
  'whisper-turbo': 'Whisper Turbo',
  'whisper-small': 'Whisper Small',
  'whisper-base': 'Whisper Base'
}

/** About how much each model downloads, in megabytes, as the catalog states it. */
const SIZES: Record<SpeechModelID, number> = {
  parakeet: 356,
  'whisper-turbo': 574,
  'whisper-small': 190,
  'whisper-base': 60
}

/** What to say of each speech model Kalka can download: its name, its strength and its size. */
export function useSpeechModelWords() {
  const welcome = useWelcomeMessages()
  return computed(() => {
    const w = welcome.value
    const hints: Record<SpeechModelID, string> = {
      parakeet: w.modelParakeet,
      'whisper-turbo': w.modelWhisperTurbo,
      'whisper-small': w.modelWhisperSmall,
      'whisper-base': w.modelWhisperBase
    }
    return (id: SpeechModelID) => ({
      name: SPEECH_MODEL_NAMES[id],
      hint: hints[id],
      size: w.voiceSize({ size: SIZES[id] })
    })
  })
}
