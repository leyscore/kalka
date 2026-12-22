import { APICallError, transcribe } from 'ai'

import { resolveModelConnectionAPIKey } from '@/app/ai/models/runtime'
import type { AIModelConnection } from '@/app/ai/models/types'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'

import { meterStream } from './level'
import { SpeechKeyError } from './services/transcribe'
import type { DictationCallbacks, DictationFailure, DictationSession } from './types'

/** OpenAI's fast transcription model; dictation is short, so speed matters more than nuance. */
export const TRANSCRIPTION_MODEL = 'gpt-4o-mini-transcribe'

/** A dictation longer than this stops by itself, so a forgotten microphone does not run on. */
export const MAX_RECORDING_MS = 120_000

// Audio goes in one request, through the desktop bridge in the app.
const desktopFetch = createTauriFetch({ timeoutMs: 60_000 })

/** Turns a whole recording into text, on this device or through a provider. */
export type Transcriber = (audio: Blob) => Promise<string>

/**
 * Dictation from a recording: the microphone records until stopped, then `transcribe` turns the
 * whole recording into text at once.
 */
export async function startRecordedDictation(
  transcribe: Transcriber,
  callbacks: DictationCallbacks,
  onTranscribing: () => void
): Promise<DictationSession> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    callbacks.onError('denied')
    return { stop: () => undefined, cancel: () => undefined }
  }
  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  let cancelled = false
  const stopMeter = meterStream(stream)
  const release = () => {
    stopMeter()
    for (const track of stream.getTracks()) track.stop()
  }
  const limit = setTimeout(() => {
    if (recorder.state === 'recording') recorder.stop()
  }, MAX_RECORDING_MS)

  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  })
  recorder.addEventListener('stop', () => {
    clearTimeout(limit)
    release()
    if (cancelled) return
    const audio = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
    if (audio.size === 0) {
      callbacks.onError('no-speech')
      return
    }
    onTranscribing()
    void transcribe(audio).then(
      (text) => (text ? callbacks.onEnd(text) : callbacks.onError('no-speech')),
      (failure: unknown) => callbacks.onError(failureOf(failure))
    )
  })
  recorder.start()

  return {
    stop: () => {
      if (recorder.state === 'recording') recorder.stop()
    },
    cancel: () => {
      cancelled = true
      if (recorder.state === 'recording') recorder.stop()
      else release()
    }
  }
}

function failureOf(error: unknown): DictationFailure {
  const refused =
    error instanceof SpeechKeyError ||
    (APICallError.isInstance(error) && (error.statusCode === 401 || error.statusCode === 403))
  return refused ? 'key' : 'failed'
}

/** The OpenAI provider's settings for a connection, through the desktop bridge in the app. */
function providerSettings(connection: AIModelConnection, apiKey: string) {
  const settings: { apiKey: string; baseURL?: string; fetch?: typeof desktopFetch } = { apiKey }
  if (connection.customBaseURL) settings.baseURL = connection.customBaseURL
  if (isTauri()) settings.fetch = desktopFetch
  return settings
}

/** Transcription through the OpenAI connection, in `lang` when the person's language is known. */
export function providerTranscriber(connection: AIModelConnection, lang: string): Transcriber {
  return (audio) => transcribeRecording(connection, audio, lang)
}

async function transcribeRecording(
  connection: AIModelConnection,
  audio: Blob,
  lang: string
): Promise<string> {
  const apiKey = await resolveModelConnectionAPIKey(connection.id)
  if (!apiKey) throw new SpeechKeyError('The OpenAI connection has no key')
  const { createOpenAI } = await import('@ai-sdk/openai')
  const openai = createOpenAI(providerSettings(connection, apiKey))
  // The spoken language helps the model; OpenAI takes it as an ISO 639-1 code.
  const language = lang.split('-')[0] || 'en'
  const result = await transcribe({
    model: openai.transcription(TRANSCRIPTION_MODEL),
    audio: new Uint8Array(await audio.arrayBuffer()),
    providerOptions: { openai: { language } }
  })
  return result.text.trim()
}
