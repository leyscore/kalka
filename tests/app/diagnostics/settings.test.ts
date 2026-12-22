import { expect, test } from 'bun:test'

import {
  diagnosticsRetentionPresets,
  resolveDiagnosticsRetention
} from '@/app/diagnostics/settings'

test.each([
  [750, 750],
  ['1234', 1234],
  [750.6, 751],
  // Within the limits
  [0, 50],
  [-9, 50],
  [1e9, 20_000],
  // No number at all
  ['', 500],
  ['many', 500],
  [null, 500],
  [Number.NaN, 500],
  [Infinity, 500]
])('%p events to keep means %d', (typed, kept) => {
  expect(resolveDiagnosticsRetention(typed)).toBe(kept)
})

test('what Settings offers is kept as it is', () => {
  const offered = [...diagnosticsRetentionPresets]
  expect(offered.map(resolveDiagnosticsRetention)).toEqual(offered)
})
