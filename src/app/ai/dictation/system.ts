import * as v from 'valibot'

import { call } from '@/app/platform/tauri/bridge'
import { IS_TAURI } from '@/constants'

import { decodeSpeech } from './audio'

/**
 * Speech models already on this computer, which the desktop app runs natively: the one macOS 26
 * ships, and Whisper models other dictation apps (MacWhisper, VoiceInk, Buzz, Handy…)
 * downloaded. Either spares the person Kalka's own download, so dictation prefers them.
 */
const Status = v.object({
  system: v.object({ available: v.boolean(), installed: v.boolean() }),
  installed: v.nullable(v.object({ app: v.string(), model: v.string() }))
})

export type ComputerSpeech = v.InferOutput<typeof Status>
export type ComputerEngine = 'system' | 'installed'

const NOTHING: ComputerSpeech = { system: { available: false, installed: false }, installed: null }
const statuses = new Map<string, Promise<ComputerSpeech>>()

/** What this computer has for `lang`; asked once per language. */
export function computerSpeech(lang: string): Promise<ComputerSpeech> {
  if (!IS_TAURI) return Promise.resolve(NOTHING)
  let status = statuses.get(lang)
  if (!status) {
    status = call('speech.status', lang)
      .then((value) => v.parse(Status, value))
      .catch(() => NOTHING)
    statuses.set(lang, status)
  }
  return status
}

/** Has macOS download its model for `lang`, ahead of the first dictation. */
export async function prepareSystemSpeech(lang: string): Promise<void> {
  if (!(await call<boolean>('speech.prepare', lang))) throw new Error('The system model failed')
  statuses.delete(lang)
}

/** Transcribes a recording with a model on this computer; the audio stays here. */
export async function transcribeOnComputer(
  engine: ComputerEngine,
  audio: Blob,
  lang: string
): Promise<string> {
  const samples = await decodeSpeech(audio)
  return call<string>('speech.transcribe', { engine, language: lang, samples })
}
