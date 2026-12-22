import { expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  requiredSetting,
  requiredSettingsURL,
  validSettingsURL
} from '@/app/settings/validation/schema'

test.each([
  ['https://example.com/v1', true],
  ['http://localhost:11434/v1', true],
  ['http://127.0.0.1:9000', true],
  ['', false],
  ['example.com', false],
  ['file:///tmp/config', false],
  ['data:text/plain,hello', false],
  // A name or a password in an address would be saved, and shown, as plain text.
  ['https://ada:secret@example.com', false],
  ['https://ada@example.com', false],
  ['https://:secret@example.com', false]
])('the address %p is accepted: %p', (address, accepted) => {
  expect(validSettingsURL(address)).toBe(accepted)
})

test('a field is trimmed, and complains in the words it was given', () => {
  const words = { requiredField: 'Champ requis', invalidURL: 'Adresse invalide' }
  const complaint = (schema: v.GenericSchema<string>, text: string) =>
    v.safeParse(schema, text).issues?.map(({ message }) => message)
  const address = requiredSettingsURL(words)
  expect(complaint(requiredSetting(words.requiredField), ' \n')).toEqual([words.requiredField])
  expect(complaint(address, 'ftp://example.com')).toEqual([words.invalidURL])
  expect(v.parse(address, ' https://example.com ')).toBe('https://example.com')
})
