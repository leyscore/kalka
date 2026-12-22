import { beforeAll, describe, expect, test } from 'bun:test'

import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { named, reopen, savedRecords } from './reopen'

beforeAll(initCodec)

function documentWith(type: SceneNode['type'], fields: Partial<SceneNode>) {
  const graph = new SceneGraph()
  graph.createNode(type, graph.getPages()[0].id, { name: 'Layer', ...fields })
  return graph
}

describe('a layer reopens with', () => {
  test.each<[string, SceneNode['type'], Partial<SceneNode>]>([
    [
      'its typography',
      'TEXT',
      {
        text: 'First\nsecond\nthird',
        fontFamily: 'Inter',
        fontSize: 17,
        lineHeight: 28,
        textAlignHorizontal: 'JUSTIFIED',
        textAlignVertical: 'BOTTOM',
        textCase: 'UPPER',
        textTruncation: 'ENDING',
        maxLines: 2
      }
    ],
    ['text read from the right', 'TEXT', { text: 'مرحبا', textDirection: 'RTL' }],
    ['a row filled from the right', 'FRAME', { layoutMode: 'HORIZONTAL', layoutDirection: 'RTL' }],
    ['its clip', 'FRAME', { clipsContent: true }],
    [
      'its padding and its gap',
      'FRAME',
      {
        layoutMode: 'VERTICAL',
        itemSpacing: 8,
        paddingTop: 1,
        paddingRight: 2,
        paddingBottom: 3,
        paddingLeft: 4,
        strokesIncludedInLayout: true
      }
    ]
  ])('%s', async (_what, type, fields) => {
    expect(named(await reopen(documentWith(type, fields)), 'Layer')).toMatchObject(fields)
  })
})

test.each([
  ['DM Sans 9pt', 'DM Sans'],
  ['Roboto Variable', 'Roboto'],
  ['Inter', 'Inter']
])('text in %s reopens in %s', async (fontFamily, family) => {
  const graph = documentWith('TEXT', { text: 'Hello', fontFamily })

  expect(named(await reopen(graph), 'Layer').fontFamily).toBe(family)
})

// The format has a list of features: one that is not in it used to make every save fail.
test('font features the format cannot name are left out, the others are kept', async () => {
  const graph = documentWith('TEXT', {
    text: '1,111.00',
    fontFeatures: [
      { tag: 'liga', enabled: false },
      { tag: 'TNUM', enabled: true },
      { tag: 'PNUM', enabled: false },
      { tag: 'SMCP', enabled: false },
      { tag: 'ZZZZ', enabled: true }
    ]
  })

  expect(named(await reopen(graph), 'Layer').fontFeatures).toEqual([
    { tag: 'LIGA', enabled: false },
    { tag: 'CALT', enabled: true },
    { tag: 'TNUM', enabled: true }
  ])
})

test('the language of a text stays in Kalka', async () => {
  const text = named(
    await reopen(documentWith('TEXT', { text: '骨', textLanguage: 'ja-JP' })),
    'Layer'
  )

  expect(text).toMatchObject({ text: '骨', textLanguage: null })
})

test('layers stretched by their frame reopen stretched one by one', async () => {
  const graph = documentWith('FRAME', { layoutMode: 'VERTICAL', counterAxisAlign: 'STRETCH' })
  graph.createNode('RECTANGLE', named(graph, 'Layer').id, { name: 'Child' })
  const reopened = await reopen(graph)

  expect(named(reopened, 'Layer').counterAxisAlign).toBe('MIN')
  expect(named(reopened, 'Child').layoutAlignSelf).toBe('STRETCH')
})

describe('text of a fixed size in auto layout', () => {
  const inColumn = (fields: Partial<SceneNode>) => {
    const graph = documentWith('FRAME', { layoutMode: 'VERTICAL' })
    const text = { name: 'Body', text: 'Two lines', textAutoResize: 'NONE', ...fields } as const
    return { graph, text: graph.createNode('TEXT', named(graph, 'Layer').id, text) }
  }

  test('says so when it was made in Kalka, and nothing it was not told', async () => {
    const records = await savedRecords(inColumn({}).graph)
    const record = records.find(({ name }) => name === 'Body')

    expect(record?.textAutoResize).toBe('NONE')
    expect([record?.lineHeight, record?.stackChildAlignSelf]).toEqual([undefined, undefined])
  })

  test('says nothing when Figma did not', async () => {
    const { graph, text } = inColumn({})
    const { source } = text
    const fig = { ...source.fig, rawNodeFields: {} }
    graph.setNodeFieldsRaw(text.id, { source: { ...source, format: 'fig', id: '1:2', fig } })
    const reopened = named(await reopen(graph), 'Body')

    expect(reopened.textAutoResize).toBe('NONE')
    expect(reopened.source.fig.rawNodeFields).not.toHaveProperty('textAutoResize')
  })
})

describe('color variables', () => {
  const rounded = (color: Color | undefined) =>
    color && [color.r, color.g, color.b, color.a].map((part) => Math.round(part * 100) / 100)

  test.each<[string, Omit<Color, 'a'> & { a?: number }, number[]]>([
    ['a color without opacity is opaque', { r: 0.2, g: 0.4, b: 0.8 }, [0.2, 0.4, 0.8, 1]],
    ['a translucent color stays so', { r: 0, g: 0, b: 0, a: 0.5 }, [0, 0, 0, 0.5]]
  ])('%s', async (_what, color, expected) => {
    const graph = new SceneGraph()
    const { id } = graph.createCollection('Colors')
    const base = graph.createVariable('base', 'COLOR', id, color as Color)
    graph.createVariable('link', 'COLOR', id, { aliasId: base.id })
    const reopened = await reopen(graph)
    const colorOf = (name: string) => {
      const variable = [...reopened.variables.values()].find((found) => found.name === name)
      return variable && rounded(reopened.resolveColorVariable(variable.id))
    }

    expect(colorOf('base')).toEqual(expected)
    expect(colorOf('link')).toEqual(expected)
  })
})
