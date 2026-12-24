import { describe, expect, test } from 'bun:test'

import { sceneNodeAttributes, sceneNodeToJSX, selectionToJSX } from '#design-jsx/index'

import { SceneGraph, type Effect, type GridTrack, type SceneNode } from '@kalka/scene-graph'

import { BLACK, draw, jsxOf, paint } from './helpers/jsx'

const RED = { r: 1, g: 0, b: 0, a: 1 }
const box = (name: string, width: number, height: number, more: Partial<SceneNode> = {}) => ({
  name,
  width,
  height,
  ...more
})
const effect = (type: Effect['type'], radius: number, y = 0, alpha = 0): Effect => ({
  type,
  radius,
  color: { ...BLACK, a: alpha },
  offset: { x: 0, y },
  spread: 0,
  visible: true
})
const padding = (vertical: number, horizontal: number) => ({
  paddingTop: vertical,
  paddingBottom: vertical,
  paddingLeft: horizontal,
  paddingRight: horizontal
})

describe('a shape', () => {
  test.each<[string, Partial<SceneNode>, string]>([
    [
      'only its name and size, not what is by default',
      { opacity: 1, rotation: 0, cornerRadius: 0 },
      ''
    ],
    ['its color', { fills: [paint({ r: 1, g: 1, b: 1, a: 1 })] }, 'bg="#FFFFFF"'],
    ['its radius', { cornerRadius: 16 }, 'rounded={16}'],
    [
      'the radius of each round corner when they differ',
      {
        cornerRadius: 20,
        independentCorners: true,
        topLeftRadius: 20,
        bottomLeftRadius: 20,
        topRightRadius: 0,
        bottomRightRadius: 0
      },
      'roundedTL={20} roundedBL={20}'
    ],
    ['its opacity and rotation', { opacity: 0.5, rotation: 45 }, 'opacity={0.5} rotate={45}'],
    [
      'its stroke',
      { strokes: [{ ...paint(RED), type: 'SOLID', weight: 2, align: 'INSIDE' }] },
      'stroke="#FF0000" strokeWidth={2}'
    ],
    [
      'a shadow and a blur in short',
      { effects: [effect('DROP_SHADOW', 8, 4, 0.2), effect('LAYER_BLUR', 4)] },
      'shadow="0 4 8 #00000033" blur={4}'
    ],
    [
      'the blur of what is behind it for what it is',
      { effects: [effect('BACKGROUND_BLUR', 12)] },
      'effects={[backgroundBlur(12)]}'
    ],
    [
      'two shadows in one attribute',
      { effects: [effect('DROP_SHADOW', 4, 2, 0.2), effect('DROP_SHADOW', 16, 8, 0.2)] },
      `effects={[
  dropShadow({ x: 0, y: 2, radius: 4, color: "#00000033" }),
  dropShadow({ x: 0, y: 8, radius: 16, color: "#00000033" })
]}`
    ]
  ])('is written with %s', (_, fields, attributes) => {
    const written = ['<Rectangle name="Card" w={320} h={200}', attributes, '/>']
    expect(jsxOf('RECTANGLE', box('Card', 320, 200, fields))).toBe(
      written.filter((part) => part !== '').join(' ')
    )
  })
})

describe('a text', () => {
  test('is written with its style around its words', () => {
    const style = { fontSize: 18, fontWeight: 700, fills: [paint(BLACK)] }
    const jsx = jsxOf('TEXT', { name: 'Title', text: 'Hello World', ...style })

    expect(jsx).toMatch(/^<Text name="Title" [^>]*>Hello World<\/Text>$/)
    for (const attribute of ['size={18}', 'weight="bold"', 'color="#000000"'])
      expect(jsx).toContain(` ${attribute}`)
  })

  test('closes itself when it is empty', () => {
    expect(jsxOf('TEXT', { name: 'Empty', text: '' })).toMatch(/^<Text name="Empty"[^>]* \/>$/)
  })

  test('says that it is read from the right', () => {
    expect(jsxOf('TEXT', { text: 'مرحبا', textDirection: 'RTL' })).toContain(' dir="rtl"')
  })
})

describe('a row or a column', () => {
  const FIXED = { primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' } as const

  test('is written with its gap, its padding and the size it does not get from its content', () => {
    const jsx = jsxOf('FRAME', {
      ...box('Row', 400, 100, padding(12, 12)),
      layoutMode: 'HORIZONTAL',
      itemSpacing: 16,
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'HUG'
    })
    expect(jsx).toBe('<Frame name="Row" flex="row" w={400} gap={16} p={12} />')
  })

  test('is written with one padding for each axis when the two sides are equal', () => {
    const jsx = jsxOf('FRAME', {
      ...box('Box', 100, 100, padding(8, 16)),
      ...FIXED,
      layoutMode: 'HORIZONTAL'
    })
    expect(jsx).toBe('<Frame name="Box" flex="row" w={100} h={100} py={8} px={16} />')
  })

  test('has its layers inside, the hidden ones too', () => {
    const jsx = jsxOf(
      'FRAME',
      { ...box('Card', 320, 200), ...FIXED, layoutMode: 'VERTICAL', itemSpacing: 8 },
      ['RECTANGLE', box('Image', 320, 120)],
      ['RECTANGLE', box('Badge', 50, 20, { visible: false })],
      ['FRAME', box('Footer', 320, 40), ['TEXT', { name: 'Label', text: 'Card title' }]]
    )
    const [open, image, badge, footer, label, ...close] = jsx.split('\n')

    expect(open).toBe('<Frame name="Card" flex="col" h={200} w={320} gap={8}>')
    expect(image).toBe('  <Rectangle name="Image" w={320} h={120} />')
    expect(badge).toBe('  <Rectangle name="Badge" w={50} h={20} visible={false} />')
    expect(footer).toBe('  <Frame name="Footer" w={320} h={40}>')
    expect(label).toMatch(/^ {4}<Text name="Label".*>Card title<\/Text>$/)
    expect(close).toEqual(['  </Frame>', '</Frame>'])
  })

  test('says its direction where it is not the one around it', () => {
    const row = { layoutMode: 'HORIZONTAL', width: 400, height: 100 } as const
    const jsx = jsxOf(
      'FRAME',
      { ...row, layoutDirection: 'RTL' },
      ['FRAME', { ...row, layoutDirection: 'LTR' }],
      ['FRAME', row]
    )
    expect(jsx.split('\n').map((line) => /dir="(\w+)"/.exec(line)?.[1])).toEqual([
      'rtl',
      'ltr',
      undefined,
      undefined
    ])
  })
})

describe('a grid', () => {
  const share: GridTrack = { sizing: 'FR', value: 1 }
  const grid = (columns: GridTrack[], rows: GridTrack[]) => ({
    ...box('Grid', 400, 300),
    layoutMode: 'GRID' as const,
    gridTemplateColumns: columns,
    gridTemplateRows: rows
  })

  test('is written with its tracks and the gaps between them', () => {
    const jsx = jsxOf('FRAME', {
      ...grid([share, share, share], [share, share]),
      ...padding(12, 12),
      gridColumnGap: 16,
      gridRowGap: 8
    })
    expect(jsx).toBe(
      '<Frame name="Grid" grid columns="1fr 1fr 1fr" rows="1fr 1fr" w={400} h={300} columnGap={16} rowGap={8} p={12} />'
    )
  })

  test('is written with tracks of every kind, and without rows or gaps it does not have', () => {
    const tracks: GridTrack[] = [
      { sizing: 'FIXED', value: 200 },
      share,
      { sizing: 'AUTO', value: 0 }
    ]
    expect(jsxOf('FRAME', { ...grid(tracks, []), gridColumnGap: 0, gridRowGap: 0 })).toBe(
      '<Frame name="Grid" grid columns="200px 1fr auto" w={400} />'
    )
  })

  test('has layers that say which cells they take', () => {
    const cells = { column: 1, row: 2, columnSpan: 2, rowSpan: 1 }
    const jsx = jsxOf('FRAME', grid([share, share], [share, share]), [
      'RECTANGLE',
      box('Wide', 100, 50, { gridPosition: cells })
    ])
    expect(jsx.split('\n')[1]).toBe(
      '  <Rectangle name="Wide" w={100} h={50} colStart={1} rowStart={2} colSpan={2} />'
    )
  })
})

test('the layers of a selection are written one after the other, a line apart', () => {
  const graph = new SceneGraph()
  const layers = [
    draw(graph, ['RECTANGLE', box('A', 10, 10)]),
    draw(graph, ['ELLIPSE', box('B', 20, 20)])
  ]
  expect(
    selectionToJSX(
      layers.map(({ id }) => id),
      graph
    )
  ).toBe('<Rectangle name="A" w={10} h={10} />\n\n<Ellipse name="B" w={20} h={20} />')
})

describe('the attributes of a layer, one by one', () => {
  test('are those of its JSX, each on one line', () => {
    const graph = new SceneGraph()
    const stroke = { ...paint(RED), type: 'SOLID', weight: 2, align: 'OUTSIDE' } as const
    const strokes = [stroke, { ...stroke, visible: false }]
    const { id } = draw(graph, ['RECTANGLE', box('Box', 100, 50, { strokes })])
    const attributes = sceneNodeAttributes(id, graph) ?? []
    const [name, w, h, written] = attributes.map(({ source }) => source)

    expect(attributes.map((attribute) => attribute.name)).toEqual(['name', 'w', 'h', 'strokes'])
    const jsx = sceneNodeToJSX(id, graph)
    expect(jsx).toStartWith(`<Rectangle ${name} ${w} ${h} strokes={[\n`)
    expect(written).not.toContain('\n')
    expect(written.replaceAll(/\s/g, '')).toBe(
      jsx.slice(jsx.indexOf('strokes='), -' />'.length).replaceAll(/\s/g, '')
    )
  })

  test('include the words of a text', () => {
    const graph = new SceneGraph()
    const { id } = draw(graph, ['TEXT', { name: 'Note', text: 'Two\nlines' }])
    expect(sceneNodeAttributes(id, graph)?.at(-1)).toEqual({
      name: 'text',
      source: String.raw`text={"Two\nlines"}`
    })
  })

  test('are none for what has no JSX, such as a page', () => {
    const graph = new SceneGraph()
    expect(sceneNodeAttributes(graph.getPages()[0].id, graph)).toBeNull()
  })
})
