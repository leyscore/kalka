import { describe, expect, test } from 'bun:test'

import { copied, pasteFromFigma, use } from '#core-tests/helpers/clipboard'

import { linkImportedInstanceChildren } from '@kalka/fig/node-change'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

describe('components copied in Figma', () => {
  test('are pasted with the row or column they lay out', () => {
    const { pasted, inside } = pasteFromFigma([
      copied(
        'SYMBOL',
        'Form',
        {
          stackMode: 'VERTICAL',
          stackSpacing: 16,
          stackPrimarySizing: 'RESIZE_TO_FIT',
          stackCounterSizing: 'RESIZE_TO_FIT'
        },
        copied('TEXT', 'Title'),
        copied('RECTANGLE', 'Line')
      )
    ])
    expect(pasted).toMatchObject([
      {
        type: 'COMPONENT',
        layoutMode: 'VERTICAL',
        itemSpacing: 16,
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'HUG'
      }
    ])
    expect(inside(pasted[0]).map(({ name }) => name)).toEqual(['Title', 'Line'])
  })

  test('give their layers to the instances copied with them, which follow later changes', () => {
    const header = copied('FRAME', 'Header')
    const card = copied('SYMBOL', 'Card', {}, header, copied('VECTOR', 'Mark'))
    const { graph, pasted, inside } = pasteFromFigma([
      card,
      use(card, [[header, { name: 'Renamed' }]])
    ])
    const [component, instance] = pasted
    expect(instance).toMatchObject({ type: 'INSTANCE', componentId: component.id })
    const originals = inside(component)
    expect(inside(instance)).toMatchObject([
      { type: 'FRAME', name: 'Renamed', componentId: originals[0].id },
      { type: 'VECTOR', name: 'Mark', componentId: originals[1].id }
    ])

    graph.updateNode(originals[0].id, { height: 50 })
    graph.syncInstances(component.id)
    expect(inside(instance)).toMatchObject([{ name: 'Renamed', height: 50 }, { name: 'Mark' }])
  })

  test('on no page come along out of sight, and their instances keep what they changed', () => {
    const key = { sessionID: 50, localID: 100 }
    const number = copied('TEXT', 'Number', { textData: { characters: '1' }, overrideKey: key })
    const day = copied('SYMBOL', 'Day', {}, number)
    const { graph, pasted, inside } = pasteFromFigma(
      [use(day, [[key, { textData: { characters: '25' } }]]), use(day)],
      { hidden: [day] }
    )
    expect(pasted.map(({ type }) => type)).toEqual(['INSTANCE', 'INSTANCE'])
    expect(pasted.flatMap(inside).map(({ text }) => text)).toEqual(['25', '1'])

    const definition = graph.getNode(pasted[0].componentId ?? '')
    expect(definition).toMatchObject({ type: 'COMPONENT', name: 'Day' })
    expect(graph.getNode(definition?.parentId ?? '')?.internalOnly).toBe(true)
  })

  test('that were not copied leave their instances as frames that look the same', () => {
    const color = { r: 0.2, g: 0.4, b: 1, a: 1 }
    const button = use(copied('SYMBOL', 'Button'), [], {
      size: { x: 120, y: 40 },
      cornerRadius: 8,
      fillPaints: [{ type: 'SOLID', color, opacity: 1, visible: true }]
    })
    const { pasted, inside } = pasteFromFigma([copied('FRAME', 'Card', {}, button)])
    expect(inside(pasted[0])).toMatchObject([
      {
        type: 'FRAME',
        name: 'Button',
        componentId: null,
        width: 120,
        height: 40,
        cornerRadius: 8,
        fills: [{ type: 'SOLID', color: { b: 1 } }]
      }
    ])
  })
})

/** A component and an instance someone added a badge to, whose layers are not linked yet. */
function withBadge(look: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const add = (
    type: 'COMPONENT' | 'INSTANCE' | 'FRAME',
    parentId: string,
    how: Partial<SceneNode>
  ) => graph.createNode(type, parentId, how)
  const component = add('COMPONENT', page, { name: 'Card' })
  const header = add('FRAME', component.id, { name: 'Header', height: 40, ...look })
  const instance = add('INSTANCE', page, { name: 'Card', componentId: component.id })
  const badge = add('FRAME', instance.id, { name: 'Badge' })
  const renamed = add('FRAME', instance.id, { name: 'Renamed', height: 40, ...look })
  const followHeader = () => {
    graph.updateNode(header.id, { height: 50 })
    graph.syncInstances(component.id)
    return graph.getChildren(instance.id)
  }
  return { graph, header, instance, badge, renamed, followHeader }
}

describe('a layer added to an instance', () => {
  test('stays its own when the layer after it is known by its key', () => {
    const { graph, header, instance, badge, renamed, followHeader } = withBadge({
      overrideKey: '1:100'
    })
    linkImportedInstanceChildren(graph, new Set([instance.id]))
    expect([badge.componentId, renamed.componentId]).toEqual([null, header.id])
    // What follows the component comes first, then what was added.
    expect(followHeader()).toEqual([renamed, badge])
    expect([renamed.height, badge.name, badge.componentId]).toEqual([50, 'Badge', null])
  })

  test('is not guessed to be the layer of the component, and nothing is lost', () => {
    const { graph, header, instance, badge, renamed, followHeader } = withBadge()
    linkImportedInstanceChildren(graph, new Set([instance.id]))
    expect([badge.componentId, renamed.componentId]).toEqual([null, null])
    const layers = followHeader()
    expect(layers).toHaveLength(3)
    expect(layers).toEqual(expect.arrayContaining([badge, renamed]))
    expect(layers.filter(({ componentId }) => componentId === header.id)).toHaveLength(1)
  })

  test.each(['without', 'with'])('is left alone by a paste %s instances', (how) => {
    // Its layers match the component's by name and place, so linking everything would take them.
    const { graph, instance, badge, renamed } = withBadge()
    graph.updateNode(renamed.id, { name: 'Header' })
    const symbol = copied('SYMBOL', 'Other', {}, copied('FRAME', 'Slot'))
    pasteFromFigma(how === 'with' ? [symbol, use(symbol)] : [copied('RECTANGLE', 'Box')], { graph })
    expect(graph.getChildren(instance.id)).toEqual([badge, renamed])
    expect([badge.componentId, renamed.componentId]).toEqual([null, null])
  })
})
