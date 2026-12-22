import { describe, expect, test } from 'bun:test'

import { parseSize } from '../src/size'
import { importNode, importNodes, layer } from './import'

test.each([
  [undefined, { value: 50, sizing: 'FIXED' }],
  [12, { value: 12, sizing: 'FIXED' }],
  ['12', { value: 12, sizing: 'FIXED' }],
  ['fill_container', { value: 50, sizing: 'FILL' }],
  ['fill_container(900)', { value: 900, sizing: 'FILL' }],
  ['fit_content', { value: 50, sizing: 'HUG' }],
  ['fit_content(900)', { value: 900, sizing: 'HUG', whenEmpty: 900 }],
  ['hug_content( 9 )', { value: 9, sizing: 'HUG', whenEmpty: 9 }],
  ['fit_content()', { value: 50, sizing: 'FIXED' }],
  ['fit_content(wide)', { value: 50, sizing: 'FIXED' }],
  ['fit_content(9)9', { value: 50, sizing: 'FIXED' }]
] as const)('reads the size %p', (size, expected) => {
  expect(parseSize(size, 50)).toEqual(expected)
})

describe('a frame', () => {
  test('is a row that fits its content unless it says otherwise', () => {
    expect(importNode({ type: 'frame' })).toMatchObject({
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    expect(importNode({ type: 'frame', layout: 'none' }).layoutMode).toBe('NONE')
  })

  test('names its sizes for the axes of its layout', () => {
    const size = { type: 'frame', width: 300, height: 'fit_content' }

    expect(importNode({ ...size, layout: 'column' })).toMatchObject({
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    expect(importNode({ ...size, layout: 'row' })).toMatchObject({
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'HUG'
    })
  })

  test('spaces and aligns its children', () => {
    expect(
      importNode({ type: 'frame', gap: 8, justifyContent: 'space-between', alignItems: 'end' })
    ).toMatchObject({
      itemSpacing: 8,
      primaryAxisAlign: 'SPACE_BETWEEN',
      counterAxisAlign: 'MAX'
    })
  })

  test.each([
    [16, [16, 16, 16, 16]],
    ['16', [16, 16, 16, 16]],
    [
      [72, 80],
      [72, 80, 72, 80]
    ],
    [
      [1, 2, 3, 4],
      [1, 2, 3, 4]
    ]
  ])('pads its sides by %p', (padding, sides) => {
    const { paddingTop, paddingRight, paddingBottom, paddingLeft } = importNode({
      type: 'frame',
      padding
    })

    expect([paddingTop, paddingRight, paddingBottom, paddingLeft]).toEqual(sides)
  })

  test('falls back on the size in fit_content(N) only while it is empty', () => {
    const size = { type: 'frame', width: 'fit_content(240)', height: 'fit_content(120)' }

    expect(importNode({ ...size, children: [] })).toMatchObject({ minWidth: 240, minHeight: 120 })
    expect(importNode({ ...size, children: [{ id: 'child', type: 'rectangle' }] })).toMatchObject({
      minWidth: null,
      minHeight: null
    })
  })
})

test.each([
  [
    'row',
    { layoutGrow: 1, layoutAlignSelf: 'AUTO' },
    { layoutGrow: 0, layoutAlignSelf: 'STRETCH' }
  ],
  [
    'column',
    { layoutGrow: 0, layoutAlignSelf: 'STRETCH' },
    { layoutGrow: 1, layoutAlignSelf: 'AUTO' }
  ],
  ['none', { layoutGrow: 0, layoutAlignSelf: 'AUTO' }, { layoutGrow: 0, layoutAlignSelf: 'AUTO' }]
])('in a %s, a child fills the width or the height', (layout, wide, tall) => {
  const graph = importNodes([
    {
      id: 'container',
      type: 'frame',
      layout,
      children: [
        { id: 'wide', type: 'frame', width: 'fill_container', height: 10 },
        { id: 'tall', type: 'frame', width: 10, height: 'fill_container' }
      ]
    }
  ])

  expect(layer(graph, 'wide')).toMatchObject(wide)
  expect(layer(graph, 'tall')).toMatchObject(tall)
})
