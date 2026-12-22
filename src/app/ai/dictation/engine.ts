import { aiModelSettings } from '@/app/ai/models/store'
import type { AIModelConnection } from '@/app/ai/models/types'
import type { DictationChoice } from '@/app/settings/preferences/choices'
import { IS_BROWSER, IS_TAURI } from '@/constants'

import { dictationChoice } from './choice'
import { localSpeechSupported } from './local/state'
import { speechKeySaved, type KeyedSpeechService } from './services/keys'
import { computerSpeech, type ComputerSpeech, type SpeechModelID } from './system'

/**
 * How dictation turns speech into text, in the order it is preferred: a model already on this
 * computer (the browser's on-device one, the one macOS ships, or a Whisper model another
 * dictation app downloaded), then Kalka's own Whisper on this device (downloaded once), then the
 * OpenAI connection the person set up, then the browser's own service. Nothing needs an account:
 * the local model works in the desktop app and every browser that runs WebAssembly.
 *
 * In Settings › Dictation the person can keep to this computer, or put a service first.
 */
export type DictationEngine =
  | { kind: 'on-device'; recognizer: SpeechRecognizerConstructor }
  | { kind: 'system'; installed: boolean }
  | { kind: 'installed'; app: string; model: string }
  /** `model`: the one the desktop app downloads and runs, where the page does not run its own. */
  | { kind: 'local'; model?: SpeechModelID }
  | { kind: 'browser'; recognizer: SpeechRecognizerConstructor }
  | { kind: 'provider'; connection: AIModelConnection }
  | { kind: 'service'; service: KeyedSpeechService }

/** The browser's recognizer, where it has one the app can use. */
export function speechRecognizer(): SpeechRecognizerConstructor | null {
  if (IS_TAURI || !IS_BROWSER) return null
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null
}

/** The first OpenAI connection in Settings › Models, which can transcribe audio. */
export function transcriptionConnection(
  connections: readonly AIModelConnection[] = aiModelSettings.value.connections
): AIModelConnection | null {
  return connections.find((connection) => connection.providerID === 'openai') ?? null
}

/** Whether the browser recognizes `lang` without sending the audio anywhere. */
async function recognizesOnDevice(
  recognizer: SpeechRecognizerConstructor,
  lang: string
): Promise<boolean> {
  if (!recognizer.available) return false
  try {
    return (await recognizer.available({ langs: [lang], processLocally: true })) === 'available'
  } catch {
    return false
  }
}

/** What the person asked for, when it can be had: a service whose account is still there. */
async function chosenService(
  choice: DictationChoice,
  connection: AIModelConnection | null
): Promise<DictationEngine | null> {
  if (choice === 'auto' || choice === 'computer') return null
  if (choice === 'openai') return connection && { kind: 'provider', connection }
  return (await speechKeySaved(choice)) ? { kind: 'service', service: choice } : null
}

/** The engine dictation would use now, or null when nothing here can transcribe. */
export async function chooseDictationEngine(
  lang: string,
  recognizer = speechRecognizer(),
  connection = transcriptionConnection(),
  // A failed download does not rule the model out: trying again downloads it again.
  local = localSpeechSupported(),
  computer: (lang: string) => Promise<ComputerSpeech> = computerSpeech,
  choice: DictationChoice = dictationChoice.value
): Promise<DictationEngine | null> {
  const service = await chosenService(choice, connection)
  if (service) return service
  if (recognizer && (await recognizesOnDevice(recognizer, lang))) {
    return { kind: 'on-device', recognizer }
  }
  const { system, installed, firstModel } = await computer(lang)
  if (system.available) return { kind: 'system', installed: system.installed }
  if (installed) return { kind: 'installed', ...installed }
  if (firstModel) return { kind: 'local', model: firstModel }
  if (local) return { kind: 'local' }
  // The rest sends the voice away.
  if (choice === 'computer') return null
  if (connection) return { kind: 'provider', connection }
  if (recognizer) return { kind: 'browser', recognizer }
  return null
}

/** Whether dictation could start at all, without asking the browser anything. */
export function canDictate(): boolean {
  return speechRecognizer() !== null || localSpeechSupported() || transcriptionConnection() !== null
}
