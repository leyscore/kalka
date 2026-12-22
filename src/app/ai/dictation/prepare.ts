import { chooseDictationEngine, type DictationEngine } from './engine'
import { downloadLocalSpeech } from './local/native'
import { whisperLanguage } from './local/protocol'
import { localSpeech } from './local/state'
import { providerTranscriber, type Transcriber } from './recorder'
import { serviceTranscriber } from './services/transcribe'
import { prepareSystemSpeech, transcribeOnComputer } from './system'

/**
 * How speech becomes text once an engine is ready: a recording transcribed whole, or the
 * browser's recognizer hearing words as they come.
 */
export type DictationRunner =
  | { engine: DictationEngine['kind']; kind: 'recorded'; transcribe: Transcriber }
  | {
      engine: DictationEngine['kind']
      kind: 'speech'
      recognizer: SpeechRecognizerConstructor
      onDevice: boolean
    }

/** Thrown when the model this device would use could not be readied. */
export class DictationModelError extends Error {
  override name = 'DictationModelError'
}

/** A transcriber tests put in place of every engine, so a run needs no speech model. */
let testTranscriber: Transcriber | null = null

/** For e2e tests only: null gives every engine back. */
export function setTestTranscriber(transcribe: Transcriber | null): void {
  if (!import.meta.env.DEV) return
  testTranscriber = transcribe
}

/**
 * Chooses the engine for `lang` and readies it: macOS's model or Kalka's own may download first,
 * which `onPreparing` announces with the engine it readies. Null when nothing here can transcribe.
 */
export async function prepareDictation(
  lang: string,
  onPreparing: (engine: DictationEngine['kind']) => void
): Promise<DictationRunner | null> {
  if (testTranscriber) return { engine: 'local', kind: 'recorded', transcribe: testTranscriber }
  const chosen = await chooseDictationEngine(lang)
  if (!chosen) return null
  const engine = chosen.kind
  switch (chosen.kind) {
    case 'system':
      if (!chosen.installed) {
        onPreparing(engine)
        await prepareSystemSpeech(lang).catch(() => {
          throw new DictationModelError('The system model failed')
        })
      }
      return {
        engine,
        kind: 'recorded',
        transcribe: (audio) => transcribeOnComputer('system', audio, lang)
      }
    case 'installed':
      return {
        engine,
        kind: 'recorded',
        transcribe: (audio) => transcribeOnComputer('installed', audio, lang)
      }
    case 'local': {
      if (chosen.model) {
        onPreparing(engine)
        await downloadLocalSpeech(chosen.model, lang).catch(() => {
          throw new DictationModelError('The local model failed')
        })
        return {
          engine,
          kind: 'recorded',
          transcribe: (audio) => transcribeOnComputer('installed', audio, lang)
        }
      }
      // The model's runtime loads only for dictation, not with the chat.
      const model = await import('./local/model')
      if (localSpeech.status !== 'ready') {
        onPreparing(engine)
        await model.prepareLocalSpeech().catch(() => {
          throw new DictationModelError('The local model failed')
        })
      }
      const language = whisperLanguage(lang)
      return {
        engine,
        kind: 'recorded',
        transcribe: (audio) => model.transcribeLocally(audio, language)
      }
    }
    case 'provider':
      return { engine, kind: 'recorded', transcribe: providerTranscriber(chosen.connection, lang) }
    case 'service':
      return { engine, kind: 'recorded', transcribe: serviceTranscriber(chosen.service, lang) }
    default:
      return {
        engine,
        kind: 'speech',
        recognizer: chosen.recognizer,
        onDevice: chosen.kind === 'on-device'
      }
  }
}
