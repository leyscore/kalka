import type { DictationSession, DictationCallbacks } from './types'

/**
 * Dictation through the browser's recognizer: words arrive as they are heard, tentative ones
 * replaced as the recognizer settles them. `onDevice` keeps the audio on this computer.
 */
export function startSpeechDictation(
  Recognizer: SpeechRecognizerConstructor,
  lang: string,
  onDevice: boolean,
  callbacks: DictationCallbacks
): DictationSession {
  const recognition = new Recognizer()
  recognition.lang = lang
  recognition.continuous = true
  recognition.interimResults = true
  if (onDevice) recognition.processLocally = true
  const settled: string[] = []
  let failed = false

  recognition.onresult = (event) => {
    let tentative = ''
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results.item(index)
      const text = result.length > 0 ? result.item(0).transcript : ''
      if (result.isFinal) settled[index] = text
      else tentative += text
    }
    callbacks.onText(joinWords([...settled, tentative]))
  }
  recognition.onerror = (event) => {
    failed = true
    callbacks.onError(speechFailure(event.error))
  }
  recognition.onend = () => {
    if (!failed) callbacks.onEnd(joinWords(settled))
  }
  recognition.start()

  return {
    stop: () => recognition.stop(),
    cancel: () => {
      failed = true
      recognition.abort()
    }
  }
}

/** The recognizer's pieces as one line, without doubled spaces. */
export function joinWords(pieces: readonly (string | undefined)[]): string {
  return pieces
    .map((piece) => piece?.trim() ?? '')
    .filter((piece) => piece.length > 0)
    .join(' ')
}

function speechFailure(code: string): 'denied' | 'no-speech' | 'failed' {
  if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
    return 'denied'
  }
  if (code === 'no-speech' || code === 'aborted') return 'no-speech'
  return 'failed'
}
