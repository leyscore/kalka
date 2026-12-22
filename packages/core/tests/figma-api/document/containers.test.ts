import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { Surface } from 'canvaskit-wasm'

import { SkiaRenderer } from '@kalka/core/canvas'
import { createEditor } from '@kalka/core/editor'
import type { FigmaNodeProxy } from '@kalka/core/figma-api'
import { initCanvasKit } from '@kalka/core/io'

import { box, ids, type Look, names, paint, place, Script } from '../helpers/script'

type Size = [width: number, height: number]
type Corner = [x: number, y: number]

/** A page, or a frame on it, with squares to put together. */
class Shelf {
  readonly figma = new Script()
  readonly parent: FigmaNodeProxy

  constructor(frame?: Look) {
    this.parent = frame
      ? this.figma.draw('FRAME', { size: [800, 800], ...frame })
      : this.figma.currentPage
  }

  square(name: string, at: Corner, size: Size = [50, 50]) {
    return this.figma.draw('RECTANGLE', { name, at, size, inside: this.parent })
  }

  /** Squares named a, b, c… from the bottom of the stack to the top. */
  fill(count: number) {
    return ['a', 'b', 'c', 'd', 'e', 'f']
      .slice(0, count)
      .map((name, index) => this.square(name, [index * 100, 0]))
  }

  get order() {
    return names(this.parent.children)
  }
}

/** Two squares from 10, 20 to 80, 90. */
const pair = (shelf: Shelf) => [
  shelf.square('near', [10, 20], [30, 30]),
  shelf.square('far', [60, 70], [20, 20])
]
const PAIR_BOX = [10, 20, 70, 70]

// Orders, names and looks were recorded with the same scripts in Figma desktop 126.

describe('where a container goes', () => {
  test('a group goes on top unless it is given an index', () => {
    const shelf = new Shelf({})
    const [a, b, c, d] = shelf.fill(4)
    const group = shelf.figma.group([b, c], shelf.parent)
    expect(group).toMatchObject({ type: 'GROUP', name: 'Group' })
    expect(shelf.order).toEqual(['a', 'd', 'Group'])
    expect(names(group.children)).toEqual(['b', 'c'])

    expect(shelf.figma.group([a, d], shelf.parent, 0).type).toBe('GROUP')
    expect(names(shelf.parent.children[0].children)).toEqual(['a', 'd'])
  })

  test('ungroup puts the layers back in its place and returns them', () => {
    const shelf = new Shelf({})
    const [, b, c] = shelf.fill(4)
    const group = shelf.figma.group([b, c], shelf.parent, 1)
    expect(shelf.order).toEqual(['a', 'Group', 'd'])
    expect(ids(shelf.figma.ungroup(group))).toEqual([b.id, c.id])
    expect(shelf.order).toEqual(['a', 'b', 'c', 'd'])
    expect(b.parent?.id).toBe(shelf.parent.id)
    expect(shelf.figma.getNodeById(group.id)).toBeNull()
  })

  test('a boolean operation holds its operands, at an index or on top', () => {
    const shelf = new Shelf({})
    const [, b, c, d, e] = shelf.fill(6)
    const union = shelf.figma.union([b, c], shelf.parent, 1)
    expect(union.type).toBe('BOOLEAN_OPERATION')
    expect(ids(union.children)).toEqual([b.id, c.id])
    expect(shelf.order).toEqual(['a', 'Union', 'd', 'e', 'f'])
    expect(shelf.figma.subtract([d, e], shelf.parent).name).toBe('Subtract')
    expect(shelf.order).toEqual(['a', 'Union', 'f', 'Subtract'])
  })

  test('a boolean operation is grey, whatever its operands', () => {
    const shelf = new Shelf({})
    const green = shelf.figma.draw('RECTANGLE', { inside: shelf.parent, fills: [paint(0, 1, 0)] })
    const union = shelf.figma.union([green, shelf.square('b', [20, 0])], shelf.parent)
    expect(shelf.figma.stored(union).fills[0]?.color.r).toBeCloseTo(217 / 255)
  })

  test('a flattened layer takes the place of its sources', () => {
    const shelf = new Shelf()
    const [, b, c] = shelf.fill(3)
    const vector = shelf.figma.flatten([b, c], shelf.figma.currentPage, 1)
    expect(ids(shelf.parent.children)).toEqual([shelf.parent.children[0].id, vector.id])
    expect(vector.type).toBe('VECTOR')
    expect([b.id, c.id].map((id) => shelf.figma.getNodeById(id))).toEqual([null, null])
  })
})

describe('the box of a container', () => {
  const COMBINE = {
    group: ({ figma, parent }: Shelf, layers: FigmaNodeProxy[]) => figma.group(layers, parent),
    union: ({ figma, parent }: Shelf, layers: FigmaNodeProxy[]) => figma.union(layers, parent),
    subtract: ({ figma, parent }: Shelf, layers: FigmaNodeProxy[]) => figma.subtract(layers, parent)
  }

  describe.each(['group', 'union', 'subtract'] as const)('%s', (kind) => {
    const combine = COMBINE[kind]

    test.each([
      ['on the page', undefined, [0, 0]],
      ['in a frame', { at: [100, 200] }, [100, 200]]
    ] as [string, Look | undefined, Corner][])('%s, spans its layers where they are', (...of) => {
      const [, frame, [left, top]] = of
      const shelf = new Shelf(frame)
      const layers = pair(shelf)
      expect(box(combine(shelf, layers))).toEqual(PAIR_BOX)
      expect(layers.map((layer) => box(layer.absoluteBoundingBox))).toEqual([
        [left + 10, top + 20, 30, 30],
        [left + 60, top + 70, 20, 20]
      ])
    })

    test('follows the axes of a turned frame', () => {
      const shelf = new Shelf({ at: [100, 200], rotation: 90 })
      expect(box(combine(shelf, pair(shelf)))).toEqual(PAIR_BOX)
    })
  })
})

// Recorded with the same script in Figma desktop 126: the layers of a group report positions in
// their container's space, and a group refits whenever a script changes one of them.
describe('a group fits its layers', () => {
  function grouped() {
    const shelf = new Shelf({ at: [1000, 0] })
    const a = shelf.square('a', [100, 100], [60, 60])
    const b = shelf.square('b', [200, 200], [60, 60])
    return { shelf, a, b, group: shelf.figma.group([a, b], shelf.parent) }
  }

  test('which keep their place in the frame', () => {
    const { a, group } = grouped()
    expect(box(group)).toEqual([100, 100, 160, 160])
    expect(place(a)).toEqual([100, 100])
    expect(a.relativeTransform).toEqual([
      [1, 0, 100],
      [0, 1, 100]
    ])
  })

  test('when one moves or grows', () => {
    const { a, b, group } = grouped()
    a.x = 50
    expect(box(group)).toEqual([50, 100, 210, 160])
    expect([a, b].map(place)).toEqual([
      [50, 100],
      [200, 200]
    ])
    b.resize(100, 60)
    expect(box(group)).toEqual([50, 100, 250, 160])
  })

  test('and takes them along when it moves', () => {
    const { a, b, group } = grouped()
    group.x = 300
    expect([a, b].map(place)).toEqual([
      [300, 100],
      [400, 200]
    ])
  })

  test('through a group inside it', () => {
    const { shelf, b, group } = grouped()
    const inner = shelf.figma.group([b], group)
    expect(box(inner)).toEqual([200, 200, 60, 60])
    expect(place(b)).toEqual([200, 200])
  })

  test('when one comes or goes, until none is left', () => {
    const { shelf, a, b, group } = grouped()
    const guest = shelf.square('guest', [500, 500], [60, 60])
    group.appendChild(guest)
    expect(box(group)).toEqual([100, 100, 460, 460])
    expect(place(guest)).toEqual([500, 500])
    shelf.parent.appendChild(guest)
    expect(box(group)).toEqual([100, 100, 160, 160])
    b.remove()
    expect(box(group)).toEqual([100, 100, 60, 60])
    a.remove()
    expect(group.removed).toBe(true)
  })
})

// Recorded with the same script in Figma desktop 126: a boolean operation takes the box of its
// result, and an empty result keeps its operands' box. Measuring needs a renderer.
describe('with a renderer', () => {
  let renderer: SkiaRenderer
  let surface: Surface | null

  beforeAll(async () => {
    const ck = await initCanvasKit()
    surface = ck.MakeSurface(64, 64)
    if (!surface) throw new Error('No CanvasKit surface')
    renderer = new SkiaRenderer(ck, surface)
  })
  afterAll(() => surface?.delete())

  function measured() {
    const shelf = new Shelf()
    shelf.figma.setRenderer(renderer)
    return shelf
  }

  test.each([
    ['UNION', [20, 20], [50, 50], [0, 0, 70, 70]],
    ['SUBTRACT', [20, 20], [50, 50], [0, 0, 50, 50]],
    ['SUBTRACT', [25, -10], [50, 70], [0, 0, 25, 50]],
    ['INTERSECT', [20, 20], [50, 50], [20, 20, 30, 30]],
    ['INTERSECT', [100, 0], [50, 50], [0, 0, 150, 50]]
  ] as [Parameters<Script['booleanOperation']>[0], Corner, Size, number[]][])(
    '%s of a square and one at %p of %p is at %p',
    (operation, at, size, result) => {
      const shelf = measured()
      const operands = [shelf.square('a', [0, 0]), shelf.square('b', at, size)]
      const combined = shelf.figma.booleanOperation(operation, ids(operands))
      expect(box(combined)).toEqual(result)
      expect(combined.children.map(place)).toEqual([[0, 0], at])
    }
  )

  test('moving an operand refits the operation', () => {
    const shelf = measured()
    const moving = shelf.square('b', [20, 20])
    const both = shelf.figma.booleanOperation('INTERSECT', [
      shelf.square('a', [0, 0]).id,
      moving.id
    ])
    moving.x = 40
    expect(box(both)).toEqual([40, 20, 10, 30])
  })

  test('flatten draws the outline of its layers', () => {
    const shelf = measured()
    const round = shelf.figma.draw('ELLIPSE', { at: [30, 10], size: [50, 40] })
    const vector = shelf.figma.flatten([shelf.square('a', [0, 0], [50, 40]), round])
    expect(box(vector)).toEqual([0, 0, 80, 50])
    expect(shelf.figma.stored(vector).vectorNetwork?.vertices.length).toBeGreaterThan(0)
  })

  test('which has no outline to draw without one', () => {
    const shelf = new Shelf()
    const vector = shelf.figma.flatten([shelf.square('a', [0, 0], [50, 40])])
    expect(box(vector)).toEqual([0, 0, 50, 40])
    expect(shelf.figma.stored(vector).vectorNetwork).toBeNull()
  })

  describe('from the canvas', () => {
    /** Runs with an editor that measures, then removes the text measurer it installs globally. */
    function withEditor(run: (editor: ReturnType<typeof createEditor>, page: string) => void) {
      const editor = createEditor()
      try {
        editor.setCanvasKit(renderer.ck, renderer)
        run(editor, editor.state.currentPageId)
      } finally {
        editor.dispose()
      }
    }
    const SQUARES = [0, 20].map((corner) => ({ x: corner, y: corner, width: 50, height: 50 }))

    test('an operation takes the box of its result too', () => {
      withEditor((editor, page) => {
        const [a, b] = SQUARES.map((at) => editor.graph.createNode('RECTANGLE', page, at).id)
        editor.select([a, b])
        editor.booleanOperationSelected('INTERSECT')
        const [made] = [...editor.state.selectedIds].map((id) => editor.graph.getNode(id))
        expect(made && box(made)).toEqual([20, 20, 30, 30])
        expect(editor.graph.getAbsolutePosition(b)).toEqual({ x: 20, y: 20 })
      })
    })

    test('undo puts back the group that it refit', () => {
      withEditor(({ graph, ...editor }, page) => {
        const group = graph.createNode('GROUP', page, { width: 200, height: 70 })
        const [a, b] = [...SQUARES, { x: 150, y: 0, width: 50, height: 50 }].map(
          (at) => graph.createNode('RECTANGLE', group.id, at).id
        )
        const corners = () => [a, b].map((id) => graph.getAbsolutePosition(id))
        const before = corners()
        editor.select([a, b])
        editor.booleanOperationSelected('INTERSECT')
        editor.undo.undo()
        expect(box(group)).toEqual([0, 0, 200, 70])
        expect(corners()).toEqual(before)
      })
    })
  })
})
