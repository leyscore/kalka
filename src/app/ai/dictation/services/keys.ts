import { appCredentialServices } from '@/app/settings/credentials/app'

import { SPEECH_CREDENTIALS, type KeyedSpeechService } from './credentials'

export type { KeyedSpeechService } from './credentials'

const { manager, resolver } = appCredentialServices

export async function speechKeySaved(service: KeyedSpeechService): Promise<boolean> {
  return (await manager.status(SPEECH_CREDENTIALS[service])) === 'configured'
}

export function speechKey(service: KeyedSpeechService): Promise<string | null> {
  return resolver.resolve(SPEECH_CREDENTIALS[service])
}

/** Saves the key, or forgets it when it is empty. */
export function setSpeechKey(service: KeyedSpeechService, entered: string): Promise<void> {
  const key = entered.trim()
  const reference = SPEECH_CREDENTIALS[service]
  return key ? manager.set(reference, key) : manager.clear(reference)
}
