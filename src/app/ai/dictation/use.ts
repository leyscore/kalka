import { computed, onScopeDispose, shallowRef } from 'vue'

import { canDictate, chooseDictationEngine, type DictationEngine } from './engine'
import { startRecordedDictation } from './recorder'
import { startSpeechDictation } from './speech'
import type { DictationFailure, DictationSession } from './types'

export type DictationState = 'idle' | 'starting' | 'listening' | 'transcribing'

export interface DictationOptions {
  /** The language spoken, as a BCP 47 tag such as `fr-FR`. */
  lang: () => string
  /** Everything heard so far; called again as words settle. */
  onText: (text: string) => void
  /** The final text of a session that heard something. */
  onEnd: (text: string) => void
  onError: (failure: DictationFailure | 'unavailable') => void
}

/**
 * Dictation for a text field: start listens, stop keeps what was said and hands it over, never
 * sending anything by itself. One session at a time; leaving the field's scope cancels it.
 */
export function useDictation(options: DictationOptions) {
  const state = shallowRef<DictationState>('idle')
  const engine = shallowRef<DictationEngine['kind'] | null>(null)
  let session: DictationSession | null = null
  let generation = 0

  // Read through a function: callbacks may have changed the state since the check above.
  const isStarting = () => state.value === 'starting'

  function finish(): void {
    session = null
    state.value = 'idle'
  }

  async function start(): Promise<void> {
    if (state.value !== 'idle') return
    const current = ++generation
    state.value = 'starting'
    const lang = options.lang()
    const chosen = await chooseDictationEngine(lang)
    if (current !== generation) return
    if (!chosen) {
      finish()
      options.onError('unavailable')
      return
    }
    engine.value = chosen.kind
    const callbacks = {
      onText: (text: string) => {
        if (current === generation) options.onText(text)
      },
      onEnd: (text: string) => {
        if (current !== generation) return
        finish()
        if (text) options.onEnd(text)
      },
      onError: (failure: DictationFailure) => {
        if (current !== generation) return
        finish()
        options.onError(failure)
      }
    }
    if (chosen.kind === 'provider') {
      session = await startRecordedDictation(chosen.connection, lang, callbacks, () => {
        if (current === generation) state.value = 'transcribing'
      })
    } else {
      session = startSpeechDictation(
        chosen.recognizer,
        lang,
        chosen.kind === 'on-device',
        callbacks
      )
    }
    // A failure while starting, such as a refused microphone, already ended the session.
    if (current === generation && isStarting()) state.value = 'listening'
  }

  /** Ends listening and keeps what was said; a recording is transcribed first. */
  function stop(): void {
    if (state.value === 'starting') {
      cancel()
      return
    }
    if (state.value === 'listening') session?.stop()
  }

  function cancel(): void {
    generation++
    session?.cancel()
    finish()
  }

  onScopeDispose(cancel)

  return {
    state,
    engine,
    active: computed(() => state.value !== 'idle'),
    /** Whether anything here can transcribe; checked again when the connections change. */
    available: computed(canDictate),
    start,
    stop,
    cancel,
    toggle: () => (state.value === 'idle' ? void start() : stop())
  }
}
