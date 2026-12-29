import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { liveEditor } from '#vue-tests/helpers/live-editor'

import type { SceneNode } from '@kalka/scene-graph'

import { MIXED } from '#vue/controls/node-props/use'
import { usePosition } from '#vue/controls/position/use'

let live: ReturnType<typeof liveEditor>
beforeEach(() => {
  live = liveEditor()
})
afterEach(() => live.close())

/** The Position section with a selected layer for each of these. */
function panelFor(...layers: Partial<SceneNode>[]) {
  const { editor, graph, page, inside } = live
  const ids = layers.map(
    (look) => graph.createNode('RECTANGLE', page.id, { width: 20, height: 20, ...look }).id
  )
  editor.select(ids)
  const position = inside(usePosition)
  return {
    position,
    shown: (field: 'x' | 'y' | 'rotation') => position.panelProp(field).value,
    places: () => ids.map((id) => graph.getNode(id)?.x)
  }
}

describe('X and Y', () => {
  test.each([
    [10.4, 10.4],
    [10.4321, 10.43],
    [-10.4, -10.4],
    [10, 10]
  ])('of a layer at %p read %p', (place, read) => {
    const { position, shown } = panelFor({ x: place, y: place })
    expect([shown('x'), shown('y')]).toEqual([read, read])
    expect([position.x.value, position.y.value]).toEqual([read, read])
  })

  test('are mixed when they differ by a fraction, not by what is too small to show', () => {
    const { shown } = panelFor({ x: 10.2, y: 5.001 }, { x: 10.4, y: 5.002 })
    expect(shown('x')).toBe(MIXED)
    expect(shown('y')).toBe(5)
  })

  test('keep the fraction that is typed, in one undo step', () => {
    const { position, shown, places } = panelFor({ x: 10.4321 })
    position.updateProp('x', 10.35)
    position.commitProp('x', 10.35, 10.43)
    expect(places()).toEqual([expect.closeTo(10.35, 6)])
    expect(shown('x')).toBe(10.35)
    live.editor.undoAction()
    expect(places()).toEqual([10.4321])
  })
})

test('the angle reads in whole degrees', () => {
  const { position, shown } = panelFor({ rotation: -30.4 })
  expect(shown('rotation')).toBe(30)
  expect(position.rotation.value).toBe(30)
})
