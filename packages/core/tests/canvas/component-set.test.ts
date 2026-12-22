import { expect, test } from 'bun:test'

import { exported } from '#core-tests/helpers/canvas/exported'
import { withStage } from '#core-tests/helpers/canvas/stage'

test('the border that the editor shows around a set of variants is not part of it', async () => {
  const { width, height, drawing } = await withStage((stage) => {
    const set = stage.add('COMPONENT_SET', { width: 40, height: 40, fills: [] })
    return exported(stage, [set], { trimTransparent: false })
  })
  expect([width, height]).toEqual([40, 40])
  expect(drawing.inkBox(1)).toEqual([])
})
