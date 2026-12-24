import { describe, expect, test } from 'bun:test'

import { reconcileRenderedLayers } from '#design-jsx/index'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { draw, type Drawing } from './helpers/jsx'

const frame = (name: string, ...inner: Drawing[]): Drawing => ['FRAME', { name }, ...inner]
const square = (name: string, width = 10): Drawing => ['RECTANGLE', { name, width }]
const dot = (name: string): Drawing => ['ELLIPSE', { name }]

/** Draws what a page has, then what its code renders now, and brings the first to the second. */
function rerender(before: Drawing[], after: Drawing[]) {
  const graph = new SceneGraph()
  const had = before.map((drawing) => draw(graph, drawing))
  const inside = had.map(({ id }) => graph.getChildren(id).map((child) => child.id))
  const rendered = after.map((drawing) => draw(graph, drawing))
  const idsOf = (layers: SceneNode[]) => layers.map(({ id }) => id)
  const { rootIds, ids } = reconcileRenderedLayers(graph, {
    existing: idsOf(had),
    rendered: idsOf(rendered)
  })
  return { graph, had: idsOf(had), inside, rendered: idsOf(rendered), rootIds, ids }
}

describe('layers rendered again', () => {
  test('stay the same layers, with what the code says now', () => {
    const card = (width: number): Drawing => [
      'FRAME',
      { name: 'Card', width: width * 4 },
      square('Swatch', width)
    ]
    const { graph, had, inside, rendered, rootIds, ids } = rerender([card(50)], [card(80)])

    expect(rootIds).toEqual(had)
    expect(graph.getNode(had[0])?.width).toBe(320)
    expect(graph.getChildren(had[0])).toMatchObject([{ id: inside[0][0], width: 80 }])
    // The rendered layers are gone; their ids lead to the ones that stayed.
    expect(graph.getNode(rendered[0])).toBeUndefined()
    expect(ids.get(rendered[0])).toBe(had[0])
  })

  test('follow the order of the code, where some are new and some are gone', () => {
    const { graph, had, inside } = rerender(
      [frame('List', square('First'), square('Second'), square('Third'))],
      [frame('List', square('Third'), dot('Bullet'), square('First'))]
    )
    const [first, second, third] = inside[0]
    const [top, middle, bottom, ...others] = graph.getChildren(had[0])

    expect([top.id, bottom.id]).toEqual([third, first])
    expect(middle).toMatchObject({ type: 'ELLIPSE', name: 'Bullet' })
    expect(others).toBeEmpty()
    expect(graph.getNode(second)).toBeUndefined()
  })

  test('are replaced when they turn into something else', () => {
    const { graph, had, inside, ids } = rerender(
      [frame('Card', square('Mark'))],
      [frame('Card', dot('Mark'))]
    )
    const [mark, ...others] = graph.getChildren(had[0])

    expect(others).toBeEmpty()
    expect(mark.type).toBe('ELLIPSE')
    expect(mark.id).not.toBe(inside[0][0])
    expect([...ids.values()]).toContain(mark.id)
  })

  test('are deleted when the code draws fewer', () => {
    const { graph, had, rootIds } = rerender([frame('One'), frame('Two')], [frame('Only one')])
    expect(rootIds).toEqual([had[0]])
    expect(graph.getPages().flatMap((page) => graph.getChildren(page.id))).toMatchObject([
      { id: had[0], name: 'Only one' }
    ])
  })
})

test('a link in the prototype leads to the layer that stayed', () => {
  const flow = frame('Flow', square('Home'), frame('Details'))
  const graph = new SceneGraph()
  const linked = draw(graph, flow)
  const rendered = draw(graph, flow)
  const [, details] = graph.getChildren(linked.id)
  const [home, target] = graph.getChildren(rendered.id)
  graph.updateNode(home.id, {
    reactions: [
      {
        trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] },
        actions: [
          {
            type: 'NODE',
            navigation: 'NAVIGATE',
            destinationId: target.id,
            transition: null,
            overlayRelativePosition: null,
            preserveScrollPosition: false,
            resetScrollPosition: false
          }
        ]
      }
    ]
  })
  reconcileRenderedLayers(graph, { existing: [linked.id], rendered: [rendered.id] })

  const [link] = graph.getChildren(linked.id)
  expect(link.reactions[0].actions).toMatchObject([{ destinationId: details.id }])
})
