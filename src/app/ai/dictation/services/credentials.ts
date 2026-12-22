import { credentialRef } from '@/app/settings/credentials/reference'
import type { SpeechService } from '@/app/settings/preferences/choices'

/** Services with a key of their own; OpenAI takes the one from Settings › Models. */
export type KeyedSpeechService = Exclude<SpeechService, 'openai'>

export const SPEECH_CREDENTIALS = {
  elevenlabs: credentialRef('elevenlabs', 'api-key'),
  groq: credentialRef('groq', 'api-key')
} as const satisfies Record<KeyedSpeechService, unknown>
