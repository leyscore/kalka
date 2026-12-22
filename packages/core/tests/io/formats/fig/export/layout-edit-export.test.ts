import { expect, test } from 'bun:test'

import { record } from '#core-tests/helpers/fig/records'

import { materializeDocument } from '@kalka/fig'

import { named, savedRecords } from '../roundtrip/reopen'

test('a row keeps the sizing Figma gave it through other edits, until that is edited', async () => {
  const hugs = 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'
  const { graph } = materializeDocument([
    record(1, 'DOCUMENT'),
    record(2, 'CANVAS', {}, 1),
    record(
      3,
      'FRAME',
      {
        name: 'Row',
        size: { x: 100, y: 28 },
        stackMode: 'HORIZONTAL',
        stackPrimarySizing: hugs,
        stackCounterSizing: 'FIXED'
      },
      2
    )
  ])
  const { id } = named(graph, 'Row')
  const saved = async () => (await savedRecords(graph)).find(({ name }) => name === 'Row')
  expect((await saved())?.stackPrimarySizing).toBe(hugs)

  // Zeros are edits too.
  graph.updateNode(id, {
    itemSpacing: 0,
    layoutGrow: 0,
    paddingLeft: 7,
    paddingRight: 9,
    counterAxisAlign: 'MAX',
    layoutDirection: 'RTL'
  })
  const edited = await saved()
  expect(edited).toMatchObject({
    stackSpacing: 0,
    stackChildPrimaryGrow: 0,
    stackHorizontalPadding: 7,
    stackPaddingRight: 9,
    stackCounterAlignItems: 'MAX',
    stackCounterSizing: 'FIXED'
  })
  // Figma has no rows from right to left.
  const direction = { pluginID: 'kalka', key: 'layoutDirection', value: 'RTL' }
  expect(edited?.pluginData).toContainEqual(direction)

  graph.updateNode(id, { primaryAxisSizing: 'FIXED' })
  expect((await saved())?.stackPrimarySizing).toBe('FIXED')
})
