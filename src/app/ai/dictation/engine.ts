import { aiModelSettings } from '@/app/ai/models/store'
import type { AIModelConnection } from '@/app/ai/models/types'
import { IS_BROWSER, IS_TAURI } from '@/constants'

import { localSpeechSupported } from './local/state'

/**
 * How dictation turns speech into text, in the order it is preferred: the browser's on-device
 * model, then Kalka's own Whisper on this device (downloaded once), then the OpenAI connection
 * the person set up, then the browser's own service. Nothing needs an account: the local model
 * works in the desktop app and every browser that runs WebAssembly.
 */
export type DictationEngine =
  | { kind: 'on-device'; recognizer: SpeechRecognizerConstructor }
  | { kind: 'local' }
  | { kind: 'browser'; recognizer: SpeechRecognizerConstructor }
  | { kind: 'provider'; connection: AIModelConnection }

/** The browser's recognizer, where it has one the app can use. */
export function speechRecognizer(): SpeechRecognizerConstructor | null {
  if (IS_TAURI || !IS_BROWSER) return null
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null
}

/** The first OpenAI connection in Settings › AI, which can transcribe audio. */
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

/** The engine dictation would use now, or null when nothing here can transcribe. */
export async function chooseDictationEngine(
  lang: string,
  recognizer = speechRecognizer(),
  connection = transcriptionConnection(),
  // A failed download does not rule the model out: trying again downloads it again.
  local = localSpeechSupported()
): Promise<DictationEngine | null> {
  if (recognizer && (await recognizesOnDevice(recognizer, lang))) {
    return { kind: 'on-device', recognizer }
  }
  if (local) return { kind: 'local' }
  if (connection) return { kind: 'provider', connection }
  if (recognizer) return { kind: 'browser', recognizer }
  return null
}

/** Whether dictation could start at all, without asking the browser anything. */
export function canDictate(): boolean {
  return speechRecognizer() !== null || localSpeechSupported() || transcriptionConnection() !== null
}
