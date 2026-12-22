import { expect, test } from 'bun:test'

import { readFixtureArrayBuffer } from '#fig-tests/helpers/fig-fixtures'
import { interpretInstance } from '#fig/instance-overrides/interpret'

import { parseFigBuffer } from '@kalka/fig'
import { nodeChangeToProps } from '@kalka/fig/node-change'
import type { NodeChange } from '@kalka/kiwi/fig/codec'

const sizingOf = (record: NodeChange, blobs: Uint8Array[] = []) =>
  nodeChangeToProps(record, blobs).primaryAxisSizing

test.each<['HUG' | 'FIXED', NodeChange]>([
  ['HUG', { stackMode: 'HORIZONTAL' }],
  ['FIXED', { stackMode: 'VERTICAL', stackPrimarySizing: 'FIXED' }],
  // Without auto layout, there is nothing to hug.
  ['FIXED', {}]
])('a frame is sized as %s along its layout by a record with %o', (sizing, record) => {
  expect(sizingOf({ type: 'FRAME', ...record })).toBe(sizing)
})

// Figma says that both hug their content, and its file has nothing about it.
test('so are the date picker of the Gold kit and the row in it', () => {
  const { nodeChanges, blobs } = parseFigBuffer(readFixtureArrayBuffer('gold-preview.fig'))
  const picker = interpretInstance(nodeChanges, '1:3516', {
    derivedBounds: true,
    onUnresolvedProperty: () => undefined
  })
  const row = picker.children.filter(({ properties }) => properties.name === 'Inline').slice(0, 1)
  expect(row).toHaveLength(1)
  for (const { properties } of [picker, ...row]) {
    expect(properties.stackPrimarySizing).toBeUndefined()
    expect(sizingOf(properties, blobs)).toBe('HUG')
  }
})
