import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import { Frame, Rectangle, sceneNodeToJSX, Text } from '@kalka/design-jsx'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { renderTree } from '#core/design-jsx'

describe('an element', () => {
  test.each([
    ['Frame', 'FRAME'],
    ['Rectangle', 'RECTANGLE'],
    ['Ellipse', 'ELLIPSE'],
    ['Line', 'LINE'],
    ['Star', 'STAR'],
    ['Group', 'GROUP'],
    ['Section', 'SECTION'],
    ['Text', 'TEXT'],
    ['Component', 'COMPONENT'],
    ['div', 'FRAME']
  ] as const)('<%s> is a layer of type %s', async (tag, type) => {
    const { layer } = await drawn(`<${tag} name="It" />`)
    expect([layer.type, layer.name]).toEqual([type, 'It'])
  })

  test('that does not exist is refused by name', () => {
    const tree = { type: 'sofa', props: {}, children: [] }
    expect(() => renderTree(new SceneGraph(), tree)).toThrow('Unknown element: <sofa>')
  })

  test('holds the elements inside it, in order', async () => {
    const { graph, layer, children } = await drawn(`
      <Frame name="Ticket" w={300} h={90}>
        <Rectangle name="Stub" w={40} h={90} />
        <Frame name="Seat"><Text>Row 7</Text></Frame>
      </Frame>`)
    expect([layer.width, layer.height]).toEqual([300, 90])
    expect(children.map(({ name }) => name)).toEqual(['Stub', 'Seat'])
    expect(graph.getChildren(children[1].id).map(({ text }) => text)).toEqual(['Row 7'])
  })

  test('goes where the caller says', async () => {
    const graph = new SceneGraph()
    const tray = graph.createNode('FRAME', graph.getPages()[0].id)
    const cup = await drawn('<Frame name="Cup" w={9} h={9} />', { graph, parentId: tray.id })
    expect(cup.layer.parentId).toBe(tray.id)
    for (const design of ['<Frame w={9} h={9} />', Frame({ w: 9, h: 9 })]) {
      const { layer } = await drawn(design, { x: 31, y: 64 })
      expect([layer.x, layer.y]).toEqual([31, 64])
    }
  })

  test('ignores comments written the HTML way', async () => {
    const { children } = await drawn('<Frame><!-- the title --><Text>Hello</Text></Frame>')
    expect(children.map(({ text }) => text)).toEqual(['Hello'])
  })
})

describe('a fragment', () => {
  test('draws all it holds on the page and gives back the first', async () => {
    const graph = new SceneGraph()
    const children = [Frame({ name: 'Left' }), Frame({ name: 'Right' })]
    const { layer } = await drawn({ type: '', props: {}, children }, { graph })
    expect(layer.name).toBe('Left')
    expect(graph.getChildren(graph.getPages()[0].id).map(({ name }) => name)).toEqual([
      'Left',
      'Right'
    ])
  })

  test('inside a frame puts what it holds in the frame', async () => {
    const { children } = await drawn('<Frame><><Text>Up</Text><Text>Down</Text></></Frame>')
    expect(children.map(({ text }) => text)).toEqual(['Up', 'Down'])
  })
})

describe('properties', () => {
  type Case = [code: string, fields: Partial<SceneNode>]

  test.each<Case>([
    ['rounded={9}', { cornerRadius: 9 }],
    [
      'roundedTL={5} roundedBR={13}',
      { independentCorners: true, topLeftRadius: 5, bottomRightRadius: 13 }
    ],
    ['opacity={0.3} rotate={25}', { opacity: 0.3, rotation: 25 }],
    ['rotation={35}', { rotation: 35 }],
    ['overflow="hidden"', { clipsContent: true }],
    [
      'px={12} py={6} pt={2}',
      { paddingTop: 2, paddingRight: 12, paddingBottom: 6, paddingLeft: 12 }
    ],
    ['flex="col" w="hug" h="hug"', { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' }],
    ['w="fill"', { layoutGrow: 1 }],
    [
      'flex="row" gap={7} justify="between" items="end" wrap',
      {
        layoutMode: 'HORIZONTAL',
        itemSpacing: 7,
        primaryAxisAlign: 'SPACE_BETWEEN',
        counterAxisAlign: 'MAX',
        layoutWrap: 'WRAP'
      }
    ],
    [
      'flex="row" justifyContent="center" alignItems="end"',
      { primaryAxisAlign: 'CENTER', counterAxisAlign: 'MAX' }
    ],
    // Aligning is laying out: without a direction it is a column.
    [
      'w={40} h={40} justify="center" items="center"',
      { layoutMode: 'VERTICAL', primaryAxisAlign: 'CENTER', counterAxisAlign: 'CENTER' }
    ]
  ])('%s', async (code, fields) => {
    expect((await drawn(`<Frame ${code} />`)).layer).toMatchObject(fields)
  })

  test('are read from a style, as React writes them', async () => {
    const { layer, children } = await drawn(`
      <div style={{ width: 210, height: 70, backgroundColor: '#0A7', borderRadius: 11 }}>
        <Text content="Buy" style={{ color: '#FFF', fontSize: 19, fontWeight: 600 }} />
      </div>`)
    expect(layer).toMatchObject({ type: 'FRAME', width: 210, height: 70, cornerRadius: 11 })
    expect(layer.fills).toHaveLength(1)
    expect(children[0]).toMatchObject({ text: 'Buy', fontSize: 19, fontWeight: 600 })
    expect(children[0].fills).toHaveLength(1)
  })

  test('a column holds its spacing and its padding for its layers', async () => {
    const content = [Rectangle({ w: 90, h: 50 }), Text({ children: 'Below', weight: 'bold' })]
    const { layer, children } = await drawn(
      Frame({ flex: 'col', gap: 13, p: 21, children: content })
    )
    expect(layer).toMatchObject({
      layoutMode: 'VERTICAL',
      itemSpacing: 13,
      paddingTop: 21,
      paddingRight: 21,
      paddingBottom: 21,
      paddingLeft: 21
    })
    expect([children[1].y, children[1].fontWeight]).toEqual([84, 700])
  })

  test('that mean nothing are named in a warning', async () => {
    const { warnings } = await drawn('<Frame w={50} mt={8} />')
    expect(warnings).toEqual(['Unsupported prop "mt" on <frame> is ignored.'])
  })

  test('aligning on the baseline is written back', async () => {
    const { graph, layer } = await drawn('<Frame flex="row" items="baseline" />')
    expect(layer.counterAxisAlign).toBe('BASELINE')
    expect(sceneNodeToJSX(layer.id, graph)).toContain('items="baseline"')
  })
})
