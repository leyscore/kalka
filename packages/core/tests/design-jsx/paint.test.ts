import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import {
  dropShadow,
  Frame,
  innerShadow,
  layerBlur,
  linearGradient,
  Rectangle,
  solid
} from '@kalka/design-jsx'

describe('paints', () => {
  test('a background and a border are one fill and one stroke', async () => {
    const { layer } = await drawn(Rectangle({ bg: '#00FF00', stroke: '#000', strokeWidth: 3 }))
    expect(layer.fills).toMatchObject([{ type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 } }])
    expect(layer.strokes).toMatchObject([{ weight: 3, color: { r: 0, g: 0, b: 0, a: 1 } }])
  })

  test.each([
    [
      'elements',
      Frame({
        fills: [
          solid('#F00'),
          linearGradient([
            ['#FFF', 0],
            ['rgba(0, 0, 0, 0)', 1]
          ])
        ]
      })
    ],
    ['code', `<Frame fills={[solid('#F00'), linearGradient([['#FFF', 0], ['#0000', 1]])]} />`]
  ])('can be listed in %s', async (_, design) => {
    const [first, second] = (await drawn(design)).layer.fills
    expect(first).toMatchObject({ type: 'SOLID', color: { r: 1, g: 0, b: 0 } })
    expect(second).toMatchObject({
      type: 'GRADIENT_LINEAR',
      gradientStops: [
        { position: 0, color: { r: 1, g: 1, b: 1, a: 1 } },
        { position: 1, color: { r: 0, g: 0, b: 0, a: 0 } }
      ]
    })
  })
})

describe('effects', () => {
  test('a shadow and a blur are written as in CSS', async () => {
    const shadow = await drawn(Frame({ shadow: '1 5 14 rgba(0,0,0,0.25)' }))
    expect(shadow.layer.effects).toMatchObject([
      { type: 'DROP_SHADOW', radius: 14, offset: { x: 1, y: 5 }, color: { a: 0.25 } }
    ])
    const blur = await drawn(Frame({ blur: 6 }))
    expect(blur.layer.effects).toMatchObject([{ type: 'LAYER_BLUR', radius: 6 }])
  })

  test('can be listed, in elements or in code', async () => {
    const listed = [
      dropShadow({ x: 2, y: 9, radius: 30 }),
      innerShadow({ color: '#0F08' }),
      layerBlur(5)
    ]
    const elements = await drawn(Frame({ effects: listed }))
    expect(elements.layer.effects).toMatchObject([
      { type: 'DROP_SHADOW', offset: { x: 2, y: 9 }, radius: 30 },
      { type: 'INNER_SHADOW', color: { r: 0, g: 1, b: 0 } },
      { type: 'LAYER_BLUR', radius: 5 }
    ])
    const code = await drawn(
      '<Frame effects={[dropShadow({ x: 2, y: 9, radius: 30 }), backgroundBlur(17)]} />'
    )
    expect(code.layer.effects).toMatchObject([
      { type: 'DROP_SHADOW', offset: { x: 2, y: 9 }, radius: 30 },
      { type: 'BACKGROUND_BLUR', radius: 17 }
    ])
  })
})

describe('an option a helper does not have', () => {
  const ignored = (name: string, helper: string, help: string) =>
    `Unsupported option "${name}" in ${helper}() is ignored. ${help}`
  const shadowOptions =
    'Supported options: color, x, y, offset, radius, spread, visible, blendMode, showShadowBehindNode.'

  test.each([
    [
      'effects={[dropShadow({ y: 2, blur: 40 }), layerBlur({ blur: 1 })]}',
      ['dropShadow', 'layerBlur'].map((helper) =>
        ignored('blur', helper, 'Use "radius", the name Figma uses.')
      )
    ],
    [
      // Told once, however many times it is written.
      `effects={[dropShadow({ tint: '#F00' }), dropShadow({ tint: '#0F0' }), backgroundBlur({ size: 2 })]}`,
      [
        ignored('tint', 'dropShadow', shadowOptions),
        ignored(
          'size',
          'backgroundBlur',
          'Supported options: radius, visible, blurType, startRadius, startOffset, endOffset.'
        )
      ]
    ],
    [
      `fills={[solid('#F00', { alpha: 1 }), linearGradient([['#000', 0], ['#FFF', 1]], { turn: 9 })]}`,
      [
        ignored('alpha', 'solid', 'Supported options: opacity, visible, blendMode.'),
        ignored(
          'turn',
          'linearGradient',
          'Supported options: opacity, visible, blendMode, transform.'
        )
      ]
    ],
    [`effects={[layerBlur(4)]} fills={[solid('#F00')]}`, undefined]
  ])('%s', async (code, warnings) => {
    expect((await drawn(`<Frame ${code} />`)).warnings).toEqual(warnings)
  })

  test('leaves the default in its place', async () => {
    const { layer } = await drawn(
      '<Frame effects={[dropShadow({ blur: 40 }), layerBlur({ blur: 1 })]} />'
    )
    expect(layer.effects.map(({ radius }) => radius)).toEqual([8, 8])
  })
})
