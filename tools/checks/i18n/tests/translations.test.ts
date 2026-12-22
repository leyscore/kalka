import { expect, test } from 'bun:test'

import { acceptedErrors, reviewLocale, type Messages } from '../src/translations.ts'

const english = {
  files: { open: 'Open', saved: { input: 'Saved {name}' }, count: { one: '1 file' } },
  variableTypes: { color: 'Color' }
}

function review(name: string, content: Record<string, Messages>, files?: string[]) {
  return reviewLocale(
    {
      name,
      files: files ?? ['index.ts', ...Object.keys(content).map((file) => `${file}.json`)],
      messages: new Map(Object.entries(content))
    },
    english
  )
}

const french = {
  files: { open: 'Ouvrir', saved: '{name} enregistré', count: { one: '1 fichier' } },
  'variable-types': { color: 'Couleur' }
}

test('a complete locale has no errors; plural forms are not compared', () => {
  expect(review('fr', french)).toEqual({
    errors: [],
    identical: [],
    mixed: [],
    translated: 3,
    total: 3
  })
})

test('files and messages must be the same as in English', () => {
  const { errors } = review('fr', {
    files: { open: 'Ouvrir', saved: '{name}', close: 'Fermer' },
    legacy: {}
  })
  expect(errors).toEqual([
    'missing: fr/variable-types.json',
    'extra: fr/legacy.json',
    'missing: fr:files.count',
    'extra: fr:files.close'
  ])
  expect(review('fr', french, ['files.json', 'variable-types.json', 'notes.md']).errors).toEqual([
    'missing: fr/index.ts',
    'extra: fr/notes.md'
  ])
})

test('placeholders must survive the translation', () => {
  const files = { ...french.files, saved: '{nom} enregistré' }
  expect(review('fr', { ...french, files }).errors).toEqual([
    'fr:files.saved: placeholders differ from source (name != nom)'
  ])
})

test('messages left in English and mixed scripts are reported by their id', () => {
  const files = { ...french.files, open: ' Open', saved: 'Kalka で {name} を保存' }
  const { errors, identical, mixed, translated } = review('ja', { ...french, files })
  expect({ errors, identical, mixed, translated }).toEqual({
    errors: [],
    identical: ['ja:files.open'],
    mixed: ['ja:files.saved'],
    translated: 2
  })
  expect(review('fr', { ...french, files }).mixed).toEqual([])
})

test('an accepted message must still need it', () => {
  const words = { problem: 'is English', list: 'English' }
  expect(acceptedErrors(['a', 'b'], ['b', 'a'], words)).toEqual([])
  expect(acceptedErrors(['a', 'new'], ['a', 'old'], words)).toEqual([
    'new: is English',
    'old: stale English entry'
  ])
})
