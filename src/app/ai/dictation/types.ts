/** Why dictation ended without text. */
export type DictationFailure = 'denied' | 'no-speech' | 'failed' | 'model' | 'key'

export interface DictationCallbacks {
  /** Everything heard so far, tentative words included; it replaces what came before. */
  onText: (text: string) => void
  /** The final text, once the session ends. */
  onEnd: (text: string) => void
  onError: (failure: DictationFailure) => void
}

/** A dictation in progress: `stop` keeps what was said, `cancel` drops it. */
export interface DictationSession {
  stop: () => void
  cancel: () => void
}
