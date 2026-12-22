import * as v from 'valibot'

import type { FetchFunction } from '@/app/http/types'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'

import { speechKey, type KeyedSpeechService } from './keys'

/** The service has no key, or refused the one it was given. */
export class SpeechKeyError extends Error {
  override name = 'SpeechKeyError'
}

interface SpeechRequest {
  url: string
  headers: (key: string) => Record<string, string>
  /** What the request says besides the recording; both services take an ISO 639-1 language. */
  fields: (language: string) => Record<string, string>
}

const REQUESTS: Record<KeyedSpeechService, SpeechRequest> = {
  elevenlabs: {
    url: 'https://api.elevenlabs.io/v1/speech-to-text',
    headers: (key) => ({ 'xi-api-key': key }),
    fields: (language) => ({
      model_id: 'scribe_v2',
      language_code: language,
      // One person speaks, and a cough is not something they typed.
      diarize: 'false',
      tag_audio_events: 'false'
    })
  },
  groq: {
    url: 'https://api.groq.com/openai/v1/audio/transcriptions',
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    fields: (language) => ({ model: 'whisper-large-v3-turbo', language })
  }
}

const Reply = v.pipe(v.string(), v.parseJson(), v.object({ text: v.string() }))

const desktopFetch = createTauriFetch({ timeoutMs: 60_000 })

/** Sends one recording to `service` and gives back its text. */
export async function transcribeWithService(
  service: KeyedSpeechService,
  audio: Blob,
  lang: string,
  key: string,
  send: FetchFunction = isTauri() ? desktopFetch : fetch
): Promise<string> {
  const { fields, headers, url } = REQUESTS[service]
  const body = new FormData()
  for (const [name, value] of Object.entries(fields(lang.split('-')[0] || 'en'))) {
    body.append(name, value)
  }
  // Both tell the format from the file's name.
  const format = /^audio\/(\w+)/.exec(audio.type)?.[1] ?? 'webm'
  body.append('file', audio, `dictation.${format}`)
  const response = await send(url, { method: 'POST', headers: headers(key), body })
  if (response.status === 401 || response.status === 403) {
    throw new SpeechKeyError(`${service} refused the key`)
  }
  if (!response.ok) throw new Error(`${service} answered ${response.status}`)
  return v.parse(Reply, await response.text()).text.trim()
}

/** Transcription by a service the person has a key for. */
export function serviceTranscriber(service: KeyedSpeechService, lang: string) {
  return async (audio: Blob): Promise<string> => {
    const key = await speechKey(service)
    if (!key) throw new SpeechKeyError(`${service} has no key`)
    return transcribeWithService(service, audio, lang, key)
  }
}
