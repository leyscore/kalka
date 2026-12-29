import { describe, expect, test } from 'bun:test'

import { BLUE, INK, line, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'
import {
  arrangements,
  leaves,
  line as edge,
  nestedLoops,
  network,
  squareWithTail
} from '#core-tests/vector/networks'

import { evenDashes } from '#core/canvas/paint/strokes'
import { regionFillGeometry } from '#core/vector/fill-geometry'

describe('dashes', () => {
  test('an odd pattern runs twice, so every dash has its gap', () => {
    expect(evenDashes()).toEqual([])
    expect(evenDashes([])).toEqual([])
    expect(evenDashes([8, 4])).toEqual([8, 4])
    expect(evenDashes([8])).toEqual([8, 8])
    expect(evenDashes([8, 4, 2])).toEqual([8, 4, 2, 8, 4, 2])
  })

  test('a single number draws dashes and gaps of that length', async () => {
    await withStage((stage) => {
      const strokes = [line(INK, 4, { dashPattern: [10] })]
      stage.add('RECTANGLE', { x: 10, y: 50, width: 80, height: 40, fills: [], strokes })
      const drawing = stage.draw()
      expect([15, 35, 55].map((x) => drawing.alpha(x, 50))).toEqual([255, 255, 255])
      expect([25, 45, 65].map((x) => drawing.alpha(x, 50))).toEqual([0, 0, 0])
    })
  })

  test('end with their stroke: a section drawn next is not dashed', async () => {
    await withStage((stage) => {
      const box = { x: 10, width: 80, height: 20 }
      stage.add('RECTANGLE', { ...box, y: 10, strokes: [line(RED, 4, { dashPattern: [10] })] })
      stage.add('SECTION', { ...box, y: 50, fills: [], strokes: [line(BLUE, 4)] })
      const drawing = stage.draw()
      const along = (y: number) =>
        Array.from({ length: 70 }, (_, x) => drawing.alpha(x + 15, y) > 128)
      expect(along(10)).toContain(false)
      expect(along(50)).not.toContain(false)
    })
  })
})

describe('alignment', () => {
  test.each([
    ['INSIDE', [30, 30, 70, 70]],
    ['CENTER', [25, 25, 75, 75]],
    ['OUTSIDE', [20, 20, 80, 80]]
  ] as const)('an %s stroke reaches as far as it should', async (align, box) => {
    await withStage((stage) => {
      const strokes = [line(INK, 10, { align })]
      stage.add('RECTANGLE', { x: 30, y: 30, width: 40, height: 40, fills: [], strokes })
      const drawing = stage.draw()
      expect(drawing.inkBox()).toEqual([...box])
      expect(drawing.alpha(50, 50)).toBe(0)
    })
  })
})

describe('the side of a vector its stroke is on', () => {
  const SIDES = [0, 1, 2, 3]
  /** Squares by left, top and size, each a region of its own or, with a rule, loops of one. */
  const squares = (boxes: [number, number, number][], rule?: 'EVENODD' | 'NONZERO') => {
    const shape = network(
      boxes.flatMap(([x, y, size]): [number, number][] => [
        [x, y],
        [x + size, y],
        [x + size, y + size],
        [x, y + size]
      ]),
      boxes.flatMap((_, box) => SIDES.map((i) => edge(box * 4 + i, box * 4 + ((i + 1) % 4)))),
      ...boxes.map((_, box) => SIDES.map((i) => box * 4 + i))
    )
    const loops = shape.regions.flatMap((region) => region.loops)
    return rule ? { ...shape, regions: [{ windingRule: rule, loops }] } : shape
  }
  const place = { x: 30, y: 30, width: 40, height: 40 }
  const ends = [
    ['INSIDE', [30, 30, 70, 70]],
    ['CENTER', [25, 25, 75, 75]],
    ['OUTSIDE', [20, 20, 80, 80]]
  ] as const

  test.each(ends)('%s, a closed one is stroked as a rectangle is', async (align, box) => {
    const vectorNetwork = squares([[0, 0, 40]])
    const fillGeometry = regionFillGeometry(vectorNetwork)
    const unmarked = { ...vectorNetwork, regions: [] }
    const strokes = [line(INK, 10, { align })]
    for (const shape of [
      { vectorNetwork },
      { vectorNetwork: unmarked },
      { vectorNetwork, fillGeometry },
      { vectorNetwork, fillGeometry, strokeGeometry: regionFillGeometry(squares([[-20, -20, 80]])) }
    ]) {
      if (align === 'CENTER' && 'strokeGeometry' in shape) continue
      await withStage((stage) => {
        stage.add('VECTOR', { ...place, ...shape, fills: [], strokes })
        const drawing = stage.draw()
        expect(drawing.inkBox()).toEqual([...box])
        expect(drawing.alpha(50, 50)).toBe(0)
      })
    }
  })

  test('a shape saved without its path is stroked outside too', async () => {
    await withStage((stage) => {
      const fillGeometry = regionFillGeometry(squares([[0, 0, 40]]))
      const strokes = [line(INK, 10, { align: 'OUTSIDE' })]
      stage.add('VECTOR', { ...place, fillGeometry, vectorNetwork: null, strokes })
      expect(stage.draw().inkBox()).toEqual([20, 20, 80, 80])
    })
  })

  test.each([
    ['INSIDE', [32, 38]],
    ['OUTSIDE', [21, 28]]
  ] as const)('%s, a saved shape that ends at its start has a whole corner', async (align, ink) => {
    const vectorNetwork = squares([[0, 0, 40]])
    // Without the command that closes it, the last byte.
    const fillGeometry = regionFillGeometry(vectorNetwork).map((outline) => ({
      ...outline,
      commandsBlob: outline.commandsBlob.slice(0, -1)
    }))
    for (const network of [vectorNetwork, null]) {
      await withStage((stage) => {
        const strokes = [line(INK, 10, { align })]
        stage.add('VECTOR', { ...place, fillGeometry, vectorNetwork: network, strokes })
        const drawing = stage.draw()
        expect(ink.map((at) => drawing.alpha(at, at))).toEqual([255, 255])
      })
    }
  })

  test('an outside stroke wider than the shape never covers its fill', async () => {
    await withStage((stage) => {
      const strokes = [line(INK, 24, { align: 'OUTSIDE' })]
      const fills = [solid(RED)]
      const small = { x: 45, y: 45, width: 10, height: 10 }
      stage.add('VECTOR', { ...small, vectorNetwork: squares([[0, 0, 10]]), fills, strokes })
      const drawing = stage.draw()
      expect(drawing.inkBox()).toEqual([21, 21, 79, 79])
      expect(drawing.count(([r, g, b, a]) => r === 255 && g + b === 0 && a === 255)).toBe(100)
    })
  })

  // The square is filled from 0 to 25 and from 75 to 100, across its middle.
  test.each([
    ['INSIDE', [5, 20, 80, 95], [12, 30, 50, 70]],
    ['OUTSIDE', [30, 70], [5, 20, 50, 80, 95]]
  ] as const)('%s, the edge of a hole is stroked on its own side', async (align, ink, bare) => {
    await withStage((stage) => {
      const vectorNetwork = squares(
        [
          [0, 0, 100],
          [25, 25, 50]
        ],
        'EVENODD'
      )
      const strokes = [line(INK, 10, { align })]
      stage.add('VECTOR', { width: 100, height: 100, vectorNetwork, strokes })
      const drawing = stage.draw()
      expect(ink.map((x) => drawing.alpha(x, 50))).toEqual(ink.map(() => 255))
      expect(bare.map((x) => drawing.alpha(x, 50))).toEqual(bare.map(() => 0))
    })
  })

  test('two squares apart in one vector are both stroked inside', async () => {
    await withStage((stage) => {
      const vectorNetwork = squares([
        [0, 0, 30],
        [50, 0, 30]
      ])
      const strokes = [line(INK, 5, { align: 'INSIDE' })]
      stage.add('VECTOR', { x: 10, y: 10, width: 80, height: 30, vectorNetwork, strokes })
      const drawing = stage.draw()
      expect(drawing.inkBox()).toEqual([10, 10, 90, 40])
      expect([12, 37, 62, 87].map((x) => drawing.alpha(x, 25))).toEqual([255, 255, 255, 255])
      expect([25, 50, 75].map((x) => drawing.alpha(x, 25))).toEqual([0, 0, 0])
    })
  })

  test('the open part of a vector is centered beside its closed part', async () => {
    await withStage((stage) => {
      const vectorNetwork = squares([[0, 0, 20]])
      vectorNetwork.vertices.push({ x: 40, y: 10 }, { x: 70, y: 10 })
      vectorNetwork.segments.push(edge(4, 5))
      const strokes = [line(INK, 10, { align: 'OUTSIDE' })]
      stage.add('VECTOR', { x: 20, y: 40, width: 70, height: 20, vectorNetwork, strokes })
      const drawing = stage.draw()
      const column = (x: number) => {
        const inked = Array.from({ length: 100 }, (_, y) => y).filter((y) => drawing.alpha(x, y))
        return [inked.at(0), inked.at(-1)]
      }
      expect(column(75)).toEqual([45, 54])
      expect(column(30)).toEqual([30, 69])
      expect(drawing.alpha(30, 50)).toBe(0)
    })
  })

  // The left side of the square is at 40, and so far from the tail that only it inks these.
  test.each([
    ['INSIDE', [42, 47], [32, 37, 53]],
    ['OUTSIDE', [32, 37], [27, 42, 47]]
  ] as const)('%s, a square with a tail keeps its side', async (align, ink, bare) => {
    const tailed = [0, 1, 2, 3].flatMap((corner) => {
      const { vertices, segments } = squareWithTail(corner, corner === 3 ? [20, 60] : [60, -20])
      const shuffled = [4, 2, 0, 3, 1].map((index) => segments[index])
      return [segments, shuffled].map((order) => ({ vertices, segments: order, regions: [] }))
    })
    for (const vectorNetwork of tailed) {
      await withStage((stage) => {
        const strokes = [line(INK, 10, { align })]
        stage.add('VECTOR', { x: 40, y: 40, width: 60, height: 60, vectorNetwork, strokes })
        const drawing = stage.draw()
        expect(ink.map((x) => drawing.alpha(x, 60))).toEqual(ink.map(() => 255))
        expect(bare.map((x) => drawing.alpha(x, 60))).toEqual(bare.map(() => 0))
      })
    }
  })

  test.each(['INSIDE', 'OUTSIDE'] as const)(
    '%s, two curves that share a point ink the same however they are drawn',
    async (align) => {
      await withStage((stage) => {
        const strokes = [line(INK, 4, { align })]
        const place = { x: 10, y: 30, width: 80, height: 40, strokes }
        // Down the middle of each leaf, whose edges are at 35 and 65.
        const rows = [32, 37, 50, 63, 68]
        const inks = arrangements(leaves()).map((vectorNetwork) => {
          const layer = stage.add('VECTOR', { ...place, vectorNetwork })
          const drawing = stage.draw()
          stage.graph.deleteNode(layer.id)
          return [30, 70].map((x) => rows.map((y) => drawing.alpha(x, y))).join(' ')
        })
        const leaf = align === 'INSIDE' ? [0, 255, 0, 255, 0] : [255, 0, 0, 0, 255]
        expect([...new Set(inks)]).toEqual([[leaf, leaf].join(' ')])
      })
    }
  )

  test.each(['INSIDE', 'OUTSIDE'] as const)(
    '%s, a loop in a loop is a hole for the stroke where it is one for the fill',
    async (align) => {
      for (const { vectorNetwork, isHole } of nestedLoops()) {
        await withStage((stage) => {
          const strokes = [line(INK, 8, { align })]
          const box = { x: 10, y: 10, width: 80, height: 80 }
          stage.add('VECTOR', { ...box, vectorNetwork, fills: [solid(RED)], strokes })
          const drawing = stage.draw()
          const [ink, red, bare] = [
            [0, 0, 0, 255],
            [255, 0, 0, 255],
            [0, 0, 0, 0]
          ]
          // Beside the left edge of the inner square, which is at 30, and in its middle.
          const inHole = align === 'OUTSIDE' ? [red, ink, bare] : [ink, bare, bare]
          const inFill = align === 'OUTSIDE' ? [red, red, red] : [ink, ink, red]
          const expected = isHole ? inHole : inFill
          expect([27, 34, 50].map((x) => drawing.at(x, 50))).toEqual(expected)
        })
      }
    }
  )

  test('open lines that cross beside a square are not darker where they meet', async () => {
    await withStage((stage) => {
      const vectorNetwork = squares([[0, 0, 100]])
      vectorNetwork.vertices.push({ x: 20, y: 50 }, { x: 80, y: 50 }, { x: 50, y: 20 })
      vectorNetwork.vertices.push({ x: 50, y: 80 })
      vectorNetwork.segments.push(edge(4, 5), edge(6, 7))
      const strokes = [line(INK, 10, { align: 'INSIDE', opacity: 0.5 })]
      stage.add('VECTOR', { width: 100, height: 100, vectorNetwork, strokes })
      const drawing = stage.draw()
      expect([30, 50, 70].map((x) => drawing.alpha(x, 50))).toEqual([128, 128, 128])
    })
  })

  test('dashes and opacity are kept', async () => {
    await withStage((stage) => {
      const strokes = [line(INK, 10, { align: 'OUTSIDE', dashPattern: [10], opacity: 0.5 })]
      stage.add('VECTOR', { ...place, vectorNetwork: squares([[0, 0, 40]]), strokes })
      const drawing = stage.draw()
      expect([35, 45, 55, 65].map((x) => drawing.alpha(x, 22))).toEqual([128, 0, 128, 0])
    })
  })
})

describe('arrow heads', () => {
  const arrow = { x: 10, y: 50, width: 70, height: 0 }

  test('a triangle is filled from its tip back, in the color of the stroke', async () => {
    await withStage((stage) => {
      const strokes = [line(RED, 4, { cap: 'ARROW_EQUILATERAL' })]
      stage.add('LINE', { ...arrow, strokes })
      const drawing = stage.draw()
      // Four times the weight is half the base; the head is the square root of three as long.
      const [, top, right, bottom] = drawing.inkBox()
      expect(right).toBe(80)
      expect([top, bottom]).toEqual([42, 58])
      expect(drawing.at(70, 53)).toEqual([255, 0, 0, 255])
      expect(drawing.alpha(60, 45)).toBe(0)
    })
  })

  test('lines are two open wings, solid on a dashed shaft', async () => {
    await withStage((stage) => {
      const strokes = [line(INK, 4, { cap: 'ARROW_LINES', dashPattern: [2, 60] })]
      stage.add('LINE', { ...arrow, strokes })
      const drawing = stage.draw()
      expect(drawing.alpha(73, 46)).toBe(255)
      expect(drawing.alpha(73, 54)).toBe(255)
      expect(drawing.alpha(68, 50)).toBe(0)
    })
  })

  test('other caps have no head', async () => {
    await withStage((stage) => {
      stage.add('LINE', { ...arrow, strokes: [line(INK, 4, { cap: 'NONE' })] })
      expect(stage.draw().inkBox()).toEqual([10, 48, 80, 52])
    })
  })
})

test('a turned layer is mirrored as it stands on the page', async () => {
  await withStage((stage) => {
    const turned = { x: 20, y: 30, width: 60, height: 40, rotation: 90, flipX: true }
    const frame = stage.add('FRAME', { ...turned, fills: [solid(INK)] })
    // Turning takes the top left corner to the top right; mirroring brings it back.
    stage.add('RECTANGLE', { width: 10, height: 10, fills: [solid(RED)] }, frame.id)
    const drawing = stage.draw()
    expect(drawing.inkBox()).toEqual([30, 20, 70, 80])
    expect(drawing.at(35, 25)).toEqual([255, 0, 0, 255])
    expect(drawing.count(([r]) => r === 255)).toBe(100)
  })
})
