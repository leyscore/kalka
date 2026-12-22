import { expect, test } from 'bun:test'

import { tokenNumberFromUnit, tokenNumberInUnit } from '@kalka/scene-graph'

test.each([
  [1.5, 'rem', 24],
  [150, 'ms', 150],
  [12, 'px', 12]
] as const)('a token of %d%s is stored as %d', (written, unit, stored) => {
  expect(tokenNumberFromUnit(written, unit)).toBe(stored)
  expect(tokenNumberInUnit(stored, unit)).toBe(written)
})
