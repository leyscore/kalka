import { describe, expect, test } from 'bun:test'

import { copied, pasteFromFigma } from '#core-tests/helpers/clipboard'

import type { NodeChange, SceneNode } from '@kalka/core'

describe('layers copied in Figma', () => {
  test('are pasted with what is inside them, each where it was', () => {
    const { pasted, inside } = pasteFromFigma([
      copied(
        'FRAME',
        'Outer',
        {},
        copied('FRAME', 'Inner', {}, copied('TEXT', 'Label', { textData: { characters: 'Hi' } })),
        copied('RECTANGLE', 'Line')
      )
    ])
    const [outer] = pasted
    const [inner, line] = inside(outer)
    expect([pasted.length, outer.name, inner.name, line.name]).toEqual([
      1,
      'Outer',
      'Inner',
      'Line'
    ])
    expect(inside(inner)).toMatchObject([{ type: 'TEXT', name: 'Label', text: 'Hi' }])
  })

  test('come without what Kalka cannot draw, nor the variables sent along', () => {
    const unknown = [
      'WIDGET',
      'STAMP',
      'STICKY',
      'CONNECTOR',
      'CODE_BLOCK',
      'SHAPE_WITH_TEXT',
      'TABLE_NODE',
      'TABLE_CELL'
    ].map((type) => copied(type, `A ${type}`))
    const mode = { sessionID: 0, localID: 4 }
    const variable = copied('VARIABLE', 'Brand', {
      variableResolvedType: 'COLOR',
      variableDataValues: {
        entries: [
          {
            modeID: mode,
            variableData: {
              dataType: 'COLOR',
              resolvedDataType: 'COLOR',
              value: { colorValue: { r: 0, g: 0, b: 1, a: 1 } }
            }
          }
        ]
      }
    })
    const variables = copied(
      'VARIABLE_SET',
      'Primitives',
      { variableSetModes: [{ id: mode, name: 'Default' }] },
      variable
    )
    const { graph, pasted } = pasteFromFigma([variables, ...unknown, copied('FRAME', 'Card')])
    expect(pasted.map(({ name }) => name)).toEqual(['Card'])
    const names = [...graph.getAllNodes()].map(({ name }) => name)
    expect(names.filter((name) => /Primitives|Brand|^A /.test(name))).toEqual([])
  })

  const solid = (r: number, b: number) => ({
    type: 'SOLID',
    color: { r, g: 0, b, a: 1 },
    opacity: 1,
    visible: true
  })
  const words = (fields: NodeChange) => ({
    fontSize: 20,
    textData: { characters: 'Words' },
    ...fields
  })

  test.each<[string, string, NodeChange, Partial<SceneNode>]>([
    [
      'paints',
      'RECTANGLE',
      { fillPaints: [solid(1, 0)], strokePaints: [solid(0, 1)], strokeWeight: 2 } as NodeChange,
      {
        fills: [expect.objectContaining({ color: { r: 1, g: 0, b: 0, a: 1 } })],
        strokes: [expect.objectContaining({ color: { r: 0, g: 0, b: 1, a: 1 }, weight: 2 })]
      }
    ],
    ['a frame that clips', 'FRAME', { frameMaskDisabled: false }, { clipsContent: true }],
    ['a frame that does not', 'FRAME', { frameMaskDisabled: true }, { clipsContent: false }],
    ['a frame that says nothing of it', 'FRAME', {}, { clipsContent: false }],
    [
      'a weight named by its style',
      'TEXT',
      words({ fontName: { family: 'PT Root UI', style: 'Medium', postscript: '' } }),
      { fontWeight: 500, italic: false }
    ],
    [
      'a weight and a slant',
      'TEXT',
      words({ fontName: { family: 'Inter', style: 'Bold Italic', postscript: '' } }),
      { fontWeight: 700, italic: true }
    ],
    [
      'spacing in pixels',
      'TEXT',
      words({
        letterSpacing: { value: 3, units: 'PIXELS' },
        lineHeight: { value: 22, units: 'PIXELS' }
      }),
      { letterSpacing: 3, lineHeight: 22 }
    ],
    [
      'spacing in percent of the size',
      'TEXT',
      words({
        letterSpacing: { value: 10, units: 'PERCENT' },
        lineHeight: { value: 120, units: 'PERCENT' }
      }),
      { letterSpacing: 2, lineHeight: 24 }
    ],
    [
      'lines as a multiple of the size',
      'TEXT',
      words({ lineHeight: { value: 1.5, units: 'RAW' } }),
      { letterSpacing: 0, lineHeight: 30 }
    ],
    ['a box of its own size', 'TEXT', words({}), { textAutoResize: 'NONE' }],
    [
      'a box as tall as its text',
      'TEXT',
      words({ textAutoResize: 'HEIGHT' }),
      { textAutoResize: 'HEIGHT' }
    ],
    [
      'a box that fits its text',
      'TEXT',
      words({ textAutoResize: 'WIDTH_AND_HEIGHT' }),
      { textAutoResize: 'WIDTH_AND_HEIGHT' }
    ]
  ])('keep %s', (_what, type, fields, look) => {
    expect(pasteFromFigma([copied(type, 'Layer', fields)]).pasted[0]).toMatchObject(look)
  })

  test('keep how each one sits in its row', () => {
    const { pasted, inside } = pasteFromFigma([
      copied(
        'FRAME',
        'Row',
        { stackMode: 'HORIZONTAL' },
        copied('FRAME', 'Stretched', { stackChildAlignSelf: 'STRETCH' }),
        copied('FRAME', 'Plain')
      )
    ])
    expect(inside(pasted[0]).map((node) => node.layoutAlignSelf)).toEqual(['STRETCH', 'AUTO'])
  })

  test('keep a part of a text with spacing measured by its own size', () => {
    const { pasted } = pasteFromFigma([
      copied('TEXT', 'Greeting', {
        fontSize: 16,
        textData: {
          characters: 'Hello World',
          characterStyleIDs: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
          styleOverrideTable: [
            {
              styleID: 1,
              fontName: { family: 'Inter', style: 'Bold', postscript: '' },
              fontSize: 20,
              lineHeight: { value: 1.5, units: 'RAW' },
              letterSpacing: { value: -2, units: 'PERCENT' }
            }
          ]
        }
      })
    ])
    const [run, ...others] = pasted[0].styleRuns
    expect(others).toEqual([])
    expect(run).toMatchObject({ start: 5, length: 6 })
    expect(run.style).toMatchObject({ fontSize: 20, fontWeight: 700, lineHeight: 30 })
    expect(run.style.letterSpacing).toBeCloseTo(-0.4)
  })
})
