import { expect, test } from 'bun:test'

import { withScope } from '@/app/editor/tokens/scopes'

test('the first scope picked limits a token that went everywhere', () => {
  expect(withScope(undefined, 'GAP', true)).toEqual(['GAP'])
  expect(withScope(['ALL_SCOPES'], 'GAP', true)).toEqual(['GAP'])
})

test('taking the last one away lets it go everywhere again', () => {
  expect(withScope(['GAP', 'OPACITY'], 'GAP', false)).toEqual(['OPACITY'])
  expect(withScope(['GAP'], 'GAP', false)).toBeUndefined()
})
