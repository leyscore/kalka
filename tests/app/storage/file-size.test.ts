import { expect, test } from 'bun:test'

import { fileSizeText } from '@/app/storage/file-size'

test.each([
  [0, '0 B'],
  [-1, '0 B'],
  [Number.NaN, '0 B'],
  [512, '512 B'],
  [2048, '2 KB'],
  [1024 * 1024 * 3, '3.0 MB'],
  [1024 * 1024 * 42.4, '42 MB'],
  [1024 ** 5 * 2, '2048 TB']
])('%d bytes read as %s', (bytes, text) => {
  expect(fileSizeText(bytes)).toBe(text)
})
