import { expect, test } from 'bun:test'

import { whisperLanguage } from '@/app/ai/dictation/local/protocol'

test('Whisper hears the language of the person’s locale, or detects it when it cannot tell', () => {
  expect(whisperLanguage('fr-FR')).toBe('fr')
  expect(whisperLanguage('zh_CN')).toBe('zh')
  expect(whisperLanguage('EN')).toBe('en')
  expect(whisperLanguage('')).toBeNull()
  expect(whisperLanguage('*')).toBeNull()
})
