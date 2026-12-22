import { expect, test } from 'bun:test'

import {
  convertLetterSpacing,
  convertLineHeight,
  mapTextDecoration,
  nodeChangeToProps
} from '#fig/node-change/index'

test('heights and spacings in hundredths are read in pixels, for the size of the text', () => {
  expect(convertLineHeight({ value: 120, units: 'PERCENT' }, 20)).toBe(24)
  expect(convertLetterSpacing({ value: 10, units: 'PERCENT' }, 20)).toBe(2)
  expect(mapTextDecoration('UNDERLINE')).toBe('UNDERLINE')
})

test.each([true, false])('auto layout has strokes and the reverse order as set: %p', (set) => {
  const fields = set ? { bordersTakeSpace: true, stackReverseZIndex: true } : {}
  expect(
    nodeChangeToProps({ type: 'FRAME', stackMode: 'HORIZONTAL', ...fields }, [])
  ).toMatchObject({
    strokesIncludedInLayout: set,
    itemReverseZIndex: set
  })
})
