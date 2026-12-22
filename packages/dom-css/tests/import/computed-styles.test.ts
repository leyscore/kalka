import { describe, expect, test } from 'bun:test'

import type { DesignStyleDeclaration } from '#dom-css/index'

import type { SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { box, elementAt, layerAt, thereAndBack } from '../layers'

/** What a style reads as, and what it is written as when that is not the same style. */
type Case = [
  style: DesignStyleDeclaration,
  fields: Partial<SceneNode>,
  written?: DesignStyleDeclaration
]

const FLEX = { display: 'flex', width: '240px', height: '120px' }

function named(cases: Case[]) {
  return cases.map(
    ([style, ...rest]) =>
      [
        Object.entries(style)
          .map((entry) => entry.join(': '))
          .join('; '),
        style,
        ...rest
      ] as const
  )
}

describe('a box', () => {
  test.each(
    named([
      [
        { width: '320px', height: '160px' },
        { type: 'FRAME', width: 320, height: 160 }
      ],
      [{ 'min-width': '30px' }, { minWidth: 30 }],
      [{ 'max-width': '480px' }, { maxWidth: 480 }],
      [{ 'min-height': '20px' }, { minHeight: 20 }],
      [{ 'max-height': '330px' }, { maxHeight: 330 }],
      [{ overflow: 'hidden' }, { clipsContent: true }],
      [{ overflow: 'clip' }, { clipsContent: true }, { overflow: 'hidden' }],
      [{ opacity: '0.75' }, { opacity: 0.75 }],
      [{ 'border-radius': '16px' }, { cornerRadius: 16, independentCorners: false }],
      [
        { 'background-color': '#FF0000' },
        { fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }] }
      ],
      [
        { position: 'absolute', left: '16px', top: '25px' },
        { x: 16, y: 25 }
      ]
    ])
  )('%s', (_, style, fields, written = style) => {
    const outer = box('div', FLEX, [box('div', { width: '40px', height: '30px', ...style })])
    const back = thereAndBack(outer)

    expect(layerAt(back.graph, 0, 0)).toMatchObject(fields)
    expect(elementAt(back.written, 0, 0).inlineStyle).toMatchObject(written)
  })

  test('has a border and a corner of its own on each side', () => {
    const sides = {
      'border-color': '#0000ff',
      'border-left-width': '4px',
      'border-bottom-width': '3px',
      'border-right-width': '2px',
      'border-top-width': '0px'
    }
    const corners = {
      'border-bottom-left-radius': '8px',
      'border-top-left-radius': '5px',
      'border-bottom-right-radius': '7px',
      'border-top-right-radius': '6px'
    }
    const { graph, written } = thereAndBack(box('div', { ...FLEX, ...sides, ...corners }))
    const layer = layerAt(graph, 0)

    expect([layer.independentStrokeWeights, layer.independentCorners]).toEqual([true, true])
    expect([
      layer.borderTopWeight,
      layer.borderRightWeight,
      layer.borderBottomWeight,
      layer.borderLeftWeight
    ]).toEqual([0, 2, 3, 4])
    expect([
      layer.topLeftRadius,
      layer.topRightRadius,
      layer.bottomRightRadius,
      layer.bottomLeftRadius
    ]).toEqual([5, 6, 7, 8])
    expect(elementAt(written, 0).inlineStyle).toMatchObject({
      ...corners,
      'border-top-width': '0px',
      'border-left-width': '4px'
    })
  })

  test('has dashes, and gaps between them, as long as its width asks for', () => {
    const dashed = { 'border-style': 'dashed', 'border-width': '4px', 'border-color': '#0000ff' }
    const { graph, written } = thereAndBack(box('div', { ...FLEX, ...dashed }))

    expect(layerAt(graph, 0).dashPattern).toEqual([12, 8])
    expect(elementAt(written, 0).inlineStyle).toMatchObject({ 'border-style': 'dashed' })
  })

  test('reads a color function inside the border and shadow shorthands', () => {
    const line = 'color(srgb 0.9 0.4 0.2)'
    const shade = 'color(srgb 0.1 0.2 0.3 / 0.12)'
    const { graph, written } = thereAndBack(
      box('div', { ...FLEX, border: `1px solid ${line}`, 'box-shadow': `0 8px 24px ${shade}` })
    )

    const { strokes, effects } = layerAt(graph, 0)
    expect(strokes).toMatchObject([{ weight: 1, color: parseColor(line) }])
    expect(effects).toMatchObject([
      { type: 'DROP_SHADOW', offset: { x: 0, y: 8 }, radius: 24, color: parseColor(shade) }
    ])
    expect(elementAt(written, 0).inlineStyle?.['box-shadow']).toContain('8px 24px')
  })
})

describe('auto layout', () => {
  test.each(
    named([
      [{ 'flex-direction': 'column' }, { layoutMode: 'VERTICAL' }],
      [{ 'flex-direction': 'row' }, { layoutMode: 'HORIZONTAL' }, { display: 'flex' }],
      [{ display: 'inline-flex' }, { layoutMode: 'HORIZONTAL' }, {}],
      [{ gap: '12px' }, { itemSpacing: 12 }],
      [
        { 'flex-wrap': 'wrap', 'row-gap': '20px' },
        { layoutWrap: 'WRAP', counterAxisSpacing: 20 }
      ],
      // Wrapped columns go sideways, so the gap between them is the one of columns.
      [
        {
          'flex-direction': 'column',
          'flex-wrap': 'wrap',
          'row-gap': '14px',
          'column-gap': '24px'
        },
        { layoutMode: 'VERTICAL', layoutWrap: 'WRAP', itemSpacing: 14, counterAxisSpacing: 24 }
      ],
      [{ 'justify-content': 'space-between' }, { primaryAxisAlign: 'SPACE_BETWEEN' }],
      [{ 'align-items': 'center' }, { counterAxisAlign: 'CENTER' }],
      [{ padding: '24px' }, { paddingTop: 24, paddingLeft: 24 }],
      [
        { 'padding-block': '8px', 'padding-inline': '12px' },
        { paddingTop: 8, paddingRight: 12 }
      ]
    ])
  )('%s', (_, style, fields, written = style) => {
    const back = thereAndBack(
      box('div', { ...FLEX, ...style }, [box('span', {}, ['Back']), box('span', {}, ['Next'])])
    )

    expect(layerAt(back.graph, 0)).toMatchObject(fields)
    expect(elementAt(back.written, 0).inlineStyle).toMatchObject(written)
  })

  test('a child can leave the flow, or align itself', () => {
    const child = { position: 'absolute', left: '16px', top: '25px', 'align-self': 'center' }
    const { graph, written } = thereAndBack(
      box('ul', { ...FLEX, 'flex-wrap': 'wrap' }, [
        box('li', { width: '80px', height: '32px', ...child })
      ])
    )

    expect(layerAt(graph, 0, 0)).toMatchObject({
      layoutAlignSelf: 'CENTER',
      layoutPositioning: 'ABSOLUTE'
    })
    expect(elementAt(written, 0, 0).inlineStyle).toMatchObject(child)
  })
})

describe('text', () => {
  test.each(
    named([
      [{ 'font-size': '18px' }, { type: 'TEXT', text: 'Plans', fontSize: 18 }],
      [{ 'font-weight': '700' }, { fontWeight: 700 }],
      [{ 'line-height': '26px' }, { lineHeight: 26 }],
      [{ 'letter-spacing': '0.2px' }, { letterSpacing: 0.2 }],
      [{ 'text-align': 'center' }, { textAlignHorizontal: 'CENTER' }],
      [{ 'text-transform': 'uppercase' }, { textCase: 'UPPER' }],
      [{ 'white-space': 'nowrap' }, { maxLines: 1 }],
      [{ opacity: '0.5' }, { opacity: 0.5 }]
    ])
  )('%s', (_, style, fields, written = style) => {
    const back = thereAndBack(box('div', {}, [box('h2', style, ['Plans'])]))

    expect(layerAt(back.graph, 0, 0)).toMatchObject(fields)
    expect(elementAt(back.written, 0, 0)).toMatchObject({ tagName: 'h2', inlineStyle: written })
  })

  test('its shadow is an effect', () => {
    const back = thereAndBack(
      box('div', {}, [box('h2', { 'text-shadow': '0px 1px 2px rgba(0, 0, 0, 0.3)' }, ['Plans'])])
    )

    expect(layerAt(back.graph, 0, 0).effects).toMatchObject([{ type: 'DROP_SHADOW', radius: 2 }])
    expect(elementAt(back.written, 0, 0).inlineStyle?.['text-shadow']).toContain('1px 2px')
  })

  test('a line break in it is still one when written back', () => {
    const { written } = thereAndBack(box('p', { width: '160px' }, ['First\nSecond']))

    expect(elementAt(written, 0, 0)).toMatchObject({
      inlineStyle: { 'white-space': 'pre-wrap' },
      children: [{ type: 'text', text: 'First\nSecond' }]
    })
  })
})

test('layers sit on a page of their own, and their elements name them', () => {
  const { graph, written } = thereAndBack(box('section', FLEX))

  expect(layerAt(graph).name).toBe('DesignDOM')
  expect(elementAt(written, 0).attrs['data-kalka-node-id']).toBe(layerAt(graph, 0).id)
})
