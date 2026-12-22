import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'
import { at, box, frame, group, stage } from '#core-tests/helpers/stage'

import type { SceneNode, VectorNetwork } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import { createResizeSnapshot } from '@kalka/scene-graph/resize'

const placeOf = ({ x, y, width, height }: SceneNode) => ({ x, y, width, height })

/** An open zigzag that fills a box of this size. */
function zigzag(size: number): VectorNetwork {
  const flat = { x: 0, y: 0 }
  return {
    vertices: [
      { x: 0, y: 0 },
      { x: size, y: size / 2 },
      { x: 0, y: size }
    ],
    segments: [0, 1].map((start) => ({
      start,
      end: start + 1,
      tangentStart: flat,
      tangentEnd: flat
    })),
    regions: []
  }
}

describe('drawing a shape', () => {
  /** Presses at a point and drags to a size, as the shape tools do. */
  function draw({ editor }: ReturnType<typeof stage>, x: number, y: number, size: number) {
    editor.undo.beginBatch('Create shape')
    const id = editor.createShape('RECTANGLE', x, y, 0, 0)
    editor.graph.updateNode(id, at(x, y, size, size / 2))
    editor.commitResize(id, at(x, y, 0, 0))
    editor.undo.commitBatch()
    return id
  }

  test('is one step, and moving it after that another', () => {
    const drawn = stage([])
    const { editor } = drawn
    const id = draw(drawn, 50, 60, 120)
    editor.graph.updateNode(id, { x: 200, y: 210 })
    editor.commitMove(new Map([[id, { x: 50, y: 60 }]]))

    const now = () => {
      const shape = editor.graph.getNode(id)
      return shape && placeOf(shape)
    }
    const seen = (['undoAction', 'undoAction', 'redoAction', 'redoAction'] as const).map((go) => {
      editor[go]()
      return now()
    })
    const there = at(50, 60, 120, 60)
    expect(seen).toEqual([there, undefined, there, at(200, 210, 120, 60)])
  })
})

describe('resizing a drawn path', () => {
  const small = { ...at(0, 0), vectorNetwork: zigzag(10) }
  const large = { ...at(0, 0, 20, 20), vectorNetwork: zigzag(20) }
  const look = (node?: SceneNode) => node && { ...placeOf(node), vectorNetwork: node.vectorNetwork }

  test.each(['alone', 'in a group'])('%s, undo gives back its points too', (where) => {
    const { editor, page, id, layer } = stage([group('Group', at(0, 0))])
    const holder = where === 'alone' ? page : id('Group')
    const path = editor.graph.createNode('VECTOR', holder, small)
    const before = createResizeSnapshot(path)
    editor.graph.updateNode(path.id, large)
    if (where === 'alone') editor.commitResize(path.id, small)
    else {
      editor.graph.updateNode(holder, at(0, 0, 20, 20))
      editor.commitGroupResize(holder, at(0, 0), new Map([[path.id, before]]))
    }

    editor.undoAction()
    expect(look(editor.graph.getNode(path.id))).toEqual(small)
    expect(layer('Group').width).toBe(10)
    editor.redoAction()
    expect(look(editor.graph.getNode(path.id))).toEqual(large)
    expect(layer('Group').width).toBe(where === 'alone' ? 10 : 20)
  })
})

describe('placing an instance', () => {
  /** A frame turned by some angle, with a 100 by 40 component in it. */
  function library(rotation = 0) {
    const drawn = stage([
      box('Before'),
      frame('Shelf', { ...at(500, 700, 300, 200), rotation }),
      frame('Target', { ...at(0, 0, 240, 180), rotation: 90 })
    ])
    const { editor, id } = drawn
    const button = editor.graph.createNode('COMPONENT', id('Shelf'), at(40, 60, 100, 40))
    const place = (...to: [x?: number, y?: number, parentId?: string]) =>
      getNodeOrThrow(
        editor.graph,
        editor.createInstanceFromComponent(button.id, ...to) ?? 'nothing was placed'
      )
    /** What a layer covers of the page, however it is turned. */
    const onPage = (node: SceneNode) => getAxisAlignedWorldBounds(node, editor.graph)
    return { ...drawn, button, place, onPage }
  }

  test('puts it on the page, to the right of its component', () => {
    const { page, place } = library()
    expect(place()).toMatchObject({ parentId: page, x: 680, y: 760 })
  })

  test('goes to the right of all a turned component covers', () => {
    const { button, place, onPage } = library(30)
    const covered = onPage(button)
    const { x, y } = place()
    expect(x).toBeCloseTo(covered.x + covered.width + 40)
    expect(y).toBeCloseTo(covered.y)
  })

  test('finds the same place on the page from inside a turned frame, and again on redo', () => {
    const { editor, id, place, onPage } = library()
    const placed = place(undefined, undefined, id('Target'))
    const check = () => {
      const { x, y } = onPage(getNodeOrThrow(editor.graph, placed.id))
      expect([x, y].map(Math.round)).toEqual([680, 760])
    }
    expect(placed.parentId).toBe(id('Target'))
    check()
    editor.undoAction()
    editor.redoAction()
    check()
  })

  test('takes the point it is dropped on as it is', () => {
    const { id, place } = library()
    expect(place(25, 35, id('Shelf'))).toMatchObject({ x: 25, y: 35, parentId: id('Shelf') })
  })

  test('selects it, and undo selects what was selected before', () => {
    const { editor, id, select, result, place } = library()
    select('Before')
    const placed = place()
    expect(result()).toBe(placed)
    editor.undoAction()
    expect(editor.graph.getNode(placed.id)).toBeUndefined()
    expect(result().id).toBe(id('Before'))
  })
})
