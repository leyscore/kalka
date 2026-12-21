import { expect, test } from 'bun:test'

import { aliasCandidates } from '@/app/editor/tokens/aliases'

import { BLUE, RED, themeWith } from '#tests/helpers/theme-tokens'

test('a token can point at the others of its type', () => {
  const { graph, tokens } = themeWith(
    ['primary', 'COLOR', BLUE],
    ['accent', 'COLOR', RED],
    ['gap', 'FLOAT', 8]
  )

  expect(aliasCandidates(graph, tokens[0])).toEqual([
    { id: 'accent', name: 'accent', collection: 'Theme', color: RED }
  ])
})

test('it cannot point at one that leads back to it, however far', () => {
  const { graph, tokens } = themeWith(
    ['top', 'FLOAT', { aliasId: 'middle' }],
    ['base', 'FLOAT', 8],
    ['middle', 'FLOAT', { aliasId: 'base' }],
    ['other', 'FLOAT', 4]
  )

  const idsFor = (index: number) => aliasCandidates(graph, tokens[index]).map(({ id }) => id)
  expect(idsFor(1)).toEqual(['other'])
  expect(idsFor(0)).toEqual(['base', 'middle', 'other'])
})
