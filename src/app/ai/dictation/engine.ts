import { aiModelSettings } from '@/app/ai/models/store'
import type { AIModelConnection } from '@/app/ai/models/types'
import { IS_BROWSER, IS_TAURI } from '@/constants'

import { localSpeechSupported } from './local/state'
import { computerSpeech, type ComputerSpeech } from './system'

/**
 * How dictation turns speech into text, in the order it is preferred: a model already on this
 * computer (the browser's on-device one, the one macOS ships, or a Whisper model another
 * dictation app downloaded), then Kalka's own Whisper on
 * this device (downloaded once), then the OpenAI connection the person set up, then the
 * browser's own service. Nothing needs an account: the local model works in the desktop app and
 * every browser that runs WebAssembly.
 */
export type DictationEngine =
  | { kind: 'on-device'; recognizer: SpeechRecognizerConstructor }
  | { kind: 'system'; installed: boolean }
  | { kind: 'installed'; app: string; model: string }
  | { kind: 'local' }
  | { kind: 'browser'; recognizer: SpeechRecognizerConstructor }
  | { kind: 'provider'; connection: AIModelConnection }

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

/** The engine dictation would use now, or null when nothing here can transcribe. */
export async function chooseDictationEngine(
  lang: string,
  recognizer = speechRecognizer(),
  connection = transcriptionConnection(),
  // A failed download does not rule the model out: trying again downloads it again.
  local = localSpeechSupported(),
  computer: (lang: string) => Promise<ComputerSpeech> = computerSpeech
): Promise<DictationEngine | null> {
  if (recognizer && (await recognizesOnDevice(recognizer, lang))) {
    return { kind: 'on-device', recognizer }
  }
  const { system, installed } = await computer(lang)
  if (system.available) return { kind: 'system', installed: system.installed }
  if (installed) return { kind: 'installed', ...installed }
  if (local) return { kind: 'local' }
  if (connection) return { kind: 'provider', connection }
  if (recognizer) return { kind: 'browser', recognizer }
  return null
}

/** Whether dictation could start at all, without asking the browser anything. */
export function canDictate(): boolean {
  return speechRecognizer() !== null || localSpeechSupported() || transcriptionConnection() !== null
}
