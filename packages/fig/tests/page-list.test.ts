import { expect, mock, test } from 'bun:test'
import { join } from 'node:path'

import { FIXTURES } from '#fig-tests/helpers/paths'

import { parseFigBuffer } from '@kalka/fig'

test('the pages of a file are told once, the hidden one included, before its layers are read', async () => {
  const bytes = await Bun.file(join(FIXTURES, 'gold-preview.fig')).arrayBuffer()
  const tell = mock()

  expect(parseFigBuffer(bytes, { onPages: tell }).nodeChanges).not.toBeEmpty()

  expect(tell.mock.calls).toEqual([
    [
      [
        { sourceId: '0:1', name: 'Page 1', position: '!', internalOnly: false },
        { sourceId: '0:2', name: 'Internal Only Canvas', position: '~', internalOnly: true }
      ]
    ]
  ])
})
