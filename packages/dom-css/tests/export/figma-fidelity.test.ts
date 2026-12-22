import { describe, expect, test } from 'bun:test'

import { frame, line, size, solid, words } from '#dom-css-tests/drawing'
import { exported } from '#dom-css-tests/export/exported'

import type { SceneNode } from '@kalka/scene-graph'

test('a frame that hugs its content has the height that its file saved only when asked to', () => {
  const list = frame('List', {
    ...size(240, 0),
    layoutMode: 'VERTICAL',
    counterAxisSizing: 'FIXED',
    primaryAxisSizing: 'HUG',
    derivedLayout: { width: 240, height: 155 }
  })
  expect(exported(list, { derivedSizes: true }).element.inlineStyle?.height).toBe('155px')
  expect(exported(list).element.inlineStyle?.height).toBeUndefined()
})

describe('text that does not fit', () => {
  // Two lines of it fit in its height.
  const styleOf = (fields: Partial<SceneNode>) =>
    exported(
      words('Text', 'Supporting line text, lorem ipsum dolor', {
        ...size(200, 40),
        lineHeight: 20,
        textAutoResize: 'NONE',
        textTruncation: 'ENDING',
        ...fields
      })
    ).element.inlineStyle

  test('ends in an ellipsis on its only line', () => {
    expect(styleOf({ maxLines: 1 })).toMatchObject({
      overflow: 'hidden',
      'white-space': 'nowrap',
      'text-overflow': 'ellipsis'
    })
  })

  test.each([
    ['its last line', 3, '3'],
    ['the last line that fits when it has no limit', null, '2']
  ])('ends on %s', (_, maxLines, clamp) => {
    expect(styleOf({ maxLines })?.['-webkit-line-clamp']).toBe(clamp)
  })

  test('shows past its box when it is not to be cut', () => {
    expect(styleOf({ textTruncation: 'DISABLED' })?.overflow).toBeUndefined()
  })
})

test('a line is a band as thick as its stroke, around where it is drawn', () => {
  const strokes = [{ ...line(2, solid(0, 0, 0)), align: 'CENTER' as const }]
  const rule = { type: 'LINE' as const, fields: { ...size(300, 0), strokes }, children: [] }
  const style = exported(rule).element.inlineStyle
  expect(style?.['box-shadow']).toBe('0 0 0 1px #000000')
  expect(style?.outline).toBeUndefined()
})

test('wrapped rows are as far apart as items when the file does not say how far', () => {
  const tags = frame('Tags', {
    layoutMode: 'HORIZONTAL',
    layoutWrap: 'WRAP',
    itemSpacing: 20,
    counterAxisSpacing: Number.NaN
  })
  expect(exported(tags).element.inlineStyle?.gap).toBe('20px')
})
