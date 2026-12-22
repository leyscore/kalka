import { expect, test } from 'bun:test'

import { readFixtureArrayBuffer } from '#fig-tests/helpers/fig-fixtures'
import { interpretInstance, resolveOccurrencePath } from '#fig/instance-overrides/interpret'

import { parseFigBuffer } from '@kalka/fig'
import { nodeChangeToProps } from '@kalka/fig/node-change'
import { stringToGuid } from '@kalka/kiwi/fig/guid'

import measured from './fixtures/gold-input-layout.json'

// Before any layout of ours: the padding and the spacing measured in Figma are not looked at here.
test('the layers of an input of the Gold kit are where Figma has them', () => {
  const { nodeChanges, blobs } = parseFigBuffer(readFixtureArrayBuffer('gold-preview.fig'))
  const input = interpretInstance(nodeChanges, '1:3503', { derivedBounds: true })
  for (const { id, x, y, width, height } of measured.nodes) {
    // Figma names a layer in an instance by the ids on the way to it, from the instance on.
    const [, ...way] = id.split(';')
    const { properties } = resolveOccurrencePath(input, way.map(stringToGuid))
    const box = nodeChangeToProps(properties, blobs)
    const drift = Math.max(
      ...(
        [
          [box.x, x],
          [box.y, y],
          [box.width, width],
          [box.height, height]
        ] as const
      ).map(([ours = Number.NaN, theirs]) => Math.abs(ours - theirs))
    )
    expect(drift, id).toBeLessThan(0.000_05)
  }
})
