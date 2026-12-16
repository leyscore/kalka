import { expect, test } from 'bun:test'

import { joinWords, startSpeechDictation } from '@/app/ai/dictation/speech'
import type { DictationFailure } from '@/app/ai/dictation/types'

import { asDouble } from '#tests/helpers/doubles'

/** A recognizer the test drives: results in, then an end or an error. */
class FakeRecognizer {
  static last: FakeRecognizer | null = null
  lang = ''
  continuous = false
  interimResults = false
  processLocally?: boolean
  started = false
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null = null
  onerror: ((event: SpeechRecognitionFailureEvent) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeRecognizer.last = this
  }
  start() {
    this.started = true
  }
  stop() {
    this.onend?.()
  }
  aborted = false
  abort() {
    this.aborted = true
  }
  hear(results: { text: string; final: boolean }[], from = 0) {
    const list = results.map(({ text, final }) => {
      const alternative = { transcript: text, confidence: 1 }
      return { isFinal: final, length: 1, item: () => alternative, 0: alternative }
    })
    this.onresult?.(
      asDouble<SpeechRecognitionResultEvent>({
        resultIndex: from,
        results: { length: list.length, item: (index: number) => list[index] }
      })
    )
  }
}

function listen(onDevice = false) {
  const heard: string[] = []
  const ended: string[] = []
  const failures: DictationFailure[] = []
  const session = startSpeechDictation(
    asDouble<SpeechRecognizerConstructor>(FakeRecognizer),
    'fr-FR',
    onDevice,
    {
      onText: (text) => heard.push(text),
      onEnd: (text) => ended.push(text),
      onError: (failure) => failures.push(failure)
    }
  )
  const recognizer = FakeRecognizer.last
  if (!recognizer) throw new Error('No recognizer started')
  return { session, recognizer, heard, ended, failures }
}

test('words show as they are heard, and only settled words remain at the end', () => {
  const { session, recognizer, heard, ended } = listen(true)
  expect(recognizer.started).toBe(true)
  expect(recognizer.processLocally).toBe(true)
  expect(recognizer.lang).toBe('fr-FR')

  recognizer.hear([{ text: 'une landing', final: false }])
  recognizer.hear([
    { text: 'une landing page', final: true },
    { text: 'pour', final: false }
  ])
  expect(heard).toEqual(['une landing', 'une landing page pour'])

  session.stop()
  expect(ended).toEqual(['une landing page'])
})

test('a refused microphone reads as denied and ends without text', () => {
  const { recognizer, ended, failures } = listen()
  recognizer.onerror?.(asDouble<SpeechRecognitionFailureEvent>({ error: 'not-allowed' }))
  recognizer.onend?.()
  expect(failures).toEqual(['denied'])
  expect(ended).toEqual([])
})

test('pieces join into one line without doubled spaces', () => {
  expect(joinWords([' une ', undefined, '', 'page '])).toBe('une page')
})
