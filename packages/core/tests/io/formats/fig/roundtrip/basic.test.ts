import { expect, test } from 'bun:test'

import { add, box, color, readFrom, shadow, solid } from '#core-tests/helpers/sketch'

import { populateFigPage } from '@kalka/core/io/formats/fig'
import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

import { named, reopen } from './reopen'

// Numbers are ones that a file has room for: it keeps half of the digits that a layer has.
const FADE: Fill = {
  ...solid(0, 0, 0, 0.5),
  type: 'GRADIENT_LINEAR',
  color: color(0, 0, 0, 0),
  gradientStops: [
    { color: color(1, 1, 1), position: 0 },
    { color: color(0, 0, 0, 0), position: 1 }
  ],
  gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}

const LAYERS: [type: SceneNode['type'], name: string, fields: Partial<SceneNode>][] = [
  [
    'RECTANGLE',
    'Header',
    {
      ...box(0, 0, 400, 80),
      independentCorners: true,
      topLeftRadius: 8,
      topRightRadius: 8,
      bottomRightRadius: 0,
      bottomLeftRadius: 0,
      fills: [solid(0.25, 0.5, 0.75), FADE],
      effects: [shadow(4, 8)]
    }
  ],
  [
    'TEXT',
    'Title',
    {
      ...box(24, 100, 352, 24),
      text: 'Hello World',
      fontSize: 18,
      fontFamily: 'Inter',
      fontWeight: 700,
      textAlignHorizontal: 'CENTER'
    }
  ],
  ['ELLIPSE', 'Circle', { ...box(176, 140, 48, 48), fills: [solid(0.75, 0.125, 0.25)] }]
]

const CARD: Partial<SceneNode> = {
  ...box(0, 0, 400, 300),
  layoutMode: 'VERTICAL',
  itemSpacing: 16,
  paddingTop: 24,
  paddingRight: 24,
  paddingBottom: 24,
  paddingLeft: 24,
  minWidth: 320,
  minHeight: 240,
  maxWidth: 500,
  maxHeight: null,
  cornerRadius: 12,
  fills: [solid(1, 1, 1)]
}

test('a document has the same pages and layers once saved and opened', async () => {
  const graph = new SceneGraph()
  const card = add(graph, 'FRAME', 'Card', CARD)
  for (const [type, name, fields] of LAYERS) add(graph, type, name, fields, card)
  const second = graph.addPage('Second')
  add(graph, 'RECTANGLE', 'Alone', box(50, 50, 100, 100), second)

  const opened = await reopen(graph)
  expect(opened.getPages().map(({ name }) => name)).toEqual(['Page 1', 'Second'])
  const [first, last] = opened.getPages().map(({ id }) => opened.getChildren(id))
  expect(first.map(({ name }) => name)).toEqual(['Card'])
  expect(first[0]).toMatchObject({ type: 'FRAME', ...CARD })
  expect(last).toMatchObject([{ type: 'RECTANGLE', name: 'Alone', ...box(50, 50, 100, 100) }])
  expect(opened.getChildren(first[0].id)).toMatchObject(
    LAYERS.map(([type, name, fields]) => ({ type, name, ...fields }))
  )
})

test('a component set is still one', async () => {
  const graph = new SceneGraph()
  const set = add(graph, 'COMPONENT_SET', 'Button', box(0, 0, 240, 80))
  add(graph, 'COMPONENT', 'Primary', box(16, 16, 96, 40), set)
  const opened = await reopen(graph)
  const button = named(opened, 'Button', 'COMPONENT_SET')
  expect(opened.getChildren(button.id).map(({ type }) => type)).toEqual(['COMPONENT'])
})

test('an internal page is there for those who ask, with layers that are read when needed', async () => {
  const graph = new SceneGraph()
  const internal = graph.addPage('Internal')
  graph.setNodeFieldsRaw(internal.id, { internalOnly: true })
  add(graph, 'RECTANGLE', 'Kept', {}, internal)

  const opened = await reopen(graph)
  expect(opened.getPages()).toHaveLength(1)
  const page = opened.getPages(true).find(({ internalOnly }) => internalOnly)
  expect(page?.name).toBe('Internal')
  expect(populateFigPage(opened, page?.id ?? '')).toBe(true)
  expect(opened.getChildren(page?.id ?? '').map(({ name }) => name)).toEqual(['Kept'])
})

test.each<[string, SceneNode['type'], Partial<SceneNode>]>([
  [
    'the alignment of text in what is now a vector',
    'VECTOR',
    { textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER' }
  ],
  ['a blend mode that says what is so without it', 'TEXT', { blendMode: 'NORMAL' }]
])('a layer of a file keeps %s', async (_, type, fields) => {
  const graph = new SceneGraph()
  readFrom(graph, add(graph, type, 'Layer', fields), '1:3', { raw: { ...fields } })
  const layer = named(await reopen(graph), 'Layer')
  expect(layer).toMatchObject(fields)
  expect(layer.source.fig.rawNodeFields).toMatchObject(fields)
})
