import { describe, expect, test } from 'bun:test'

import { setupDrawing } from '#core-tests/helpers/drawn-page'

import { getWorldMatrix, type SceneNode } from '@kalka/scene-graph'
import Matrix from '@kalka/scene-graph/matrix'

const VIEW = 'viewBox="0 0 100 100"'

/** The numbers that tell where a layer is and how it is turned. */
const placed = ({ x, y, width, height, rotation }: SceneNode) =>
  [x, y, width, height, rotation].map((value) => Math.round(value * 10) / 10 + 0)

/** The corners of what a layer draws, in shares of its box. */
const cornersOf = ({ slant }: SceneNode) =>
  slant?.map(({ x, y }) => [x, y].map((share) => Math.round(share * 100) / 100))

/** Those of a square that `skewX(45)` slants. */
const SLANTED = [
  [0, 0],
  [0.5, 0],
  [1, 1],
  [0.5, 1]
]

function setup(...drawing: Parameters<typeof setupDrawing>) {
  const { editor, layer, edit, ...rest } = setupDrawing(...drawing)
  const change = (name: string, changes: Partial<SceneNode>) =>
    edit(() => editor.updateNodeWithUndo(layer(name).id, changes, 'Edit'))
  return { editor, layer, edit, change, ...rest }
}

describe('the outline of a turned shape in an SVG of a page', () => {
  test.each([
    ['a path', '<path id="x" d="M20 40h60v20h-40z" transform="rotate(30 50 50)"/>', 30],
    ['a polygon', '<polygon id="x" points="20,40 80,40 50,60" transform="rotate(30 50 50)"/>', 30],
    [
      'a stretched rectangle',
      '<rect id="x" x="10" y="40" width="30" height="20" transform="rotate(-20 50 50) translate(0) scale(2 1)"/>',
      -20
    ],
    [
      'a mirrored path',
      '<path id="x" d="M20 40h60v20h-40z" transform="translate(100) scale(-1 1) rotate(20 50 50)"/>',
      -20
    ]
  ])('is that of %s before its turn', (_, shape, turn) => {
    const { layer } = setup(shape)
    expect(placed(layer('x')).slice(2)).toEqual([60, 20, turn])
  })

  test('is slanted as a skewed shape is, in an upright box', () => {
    const { layer } = setup(
      '<rect id="skewed" width="20" height="20" transform="skewX(45)"/><path id="plain" d="M10 10h20v5z"/>'
    )
    expect(placed(layer('skewed'))).toEqual([0, 0, 40, 20, 0])
    expect(cornersOf(layer('skewed'))).toEqual(SLANTED)
    expect(layer('plain').slant).toBeNull()
    expect(placed(layer('plain'))).toEqual([10, 10, 20, 5, 0])
  })

  test('turns with a path, which is moved and turned back by its transform', () => {
    const { change } = setup('<path id="x" d="M20 40h60v20h-60z" transform="rotate(30 50 50)"/>')
    expect(change('x', { x: 25 })).toContain('transform="translate(5) rotate(30 50 50)"/>')
    expect(change('x', { rotation: 50 })).toContain('transform="translate(5) rotate(50 50 50)"/>')
    expect(change('x', { rotation: 0 })).toContain('transform="translate(5)"/>')
  })

  test('turns in the copies of a shape too, each its own way', () => {
    const { editor, layer, edit } = setup(
      '<path id="x" d="M0 0h20v10h-20z"/><use id="turned" href="#x" transform="translate(60 0) rotate(90)"/>'
    )
    const copy = () => editor.graph.getChildren(layer('turned').id)[0]
    const middle = (node: SceneNode) => {
      const { x, y } = Matrix.mapPoint(getWorldMatrix(node, editor.graph), {
        x: node.width / 2,
        y: node.height / 2
      })
      return [x, y].map(Math.round)
    }
    expect(placed(layer('turned'))).toEqual([45, 5, 20, 10, 90])
    expect(placed(copy())).toEqual([0, 0, 20, 10, 0])
    expect(middle(copy())).toEqual([55, 10])
    edit(() => editor.updateNodeWithUndo(layer('x').id, { x: 10, rotation: 45 }, 'Edit'))
    expect(copy().rotation).toBeCloseTo(45)
    expect(middle(copy())).toEqual([55, 20])
  })
})

describe('the outline of a group in an SVG of a page', () => {
  const TURNED =
    '<g id="g" transform="rotate(30 50 50)"><rect id="a" x="20" y="40" width="60" height="20"/><rect id="b" x="70" y="60" width="10" height="10" transform="rotate(90 75 65)"/></g>'

  test('turns with it, and what it holds is turned in it', () => {
    const { layer } = setup(TURNED)
    expect(placed(layer('g')).slice(2)).toEqual([60, 30, 30])
    expect(placed(layer('a'))).toEqual([0, 0, 60, 20, 0])
    expect(placed(layer('b')).slice(2)).toEqual([10, 10, 90])
  })

  test('stays around what it holds, and moves and turns by its transform', () => {
    const { editor, layer, change } = setup(TURNED)
    expect(change('a', { x: -10 })).toContain('<rect id="a" x="10" y="40"')
    change('a', { x: -10 })
    editor.undoAction()
    const { x } = layer('g')
    expect(change('g', { x: x + 5 })).toContain(
      '<g id="g" transform="translate(5) rotate(30 50 50)">'
    )
    expect(change('g', { rotation: 0 })).not.toContain('rotate(30')
  })

  test('fits what it holds along its own sides after an edit', () => {
    const { editor, layer } = setup(TURNED)
    editor.updateNodeWithUndo(layer('a').id, { x: -10 }, 'Move')
    const g = layer('g')
    expect(Math.round(g.width)).toBe(70)
    expect(layer('a').x).toBeCloseTo(0)
    editor.undoAction()
    expect(Math.round(layer('g').width)).toBe(60)
  })

  test('is slanted as a skewed one is, around what it holds', () => {
    const { layer } = setup(
      '<g id="g" transform="skewX(45)"><rect width="10" height="10"/><rect y="10" width="20" height="10"/></g>'
    )
    expect(placed(layer('g'))).toEqual([0, 0, 40, 20, 0])
    expect(cornersOf(layer('g'))).toEqual(SLANTED)
  })
})

describe('a shape that a style turns in an SVG of a page', () => {
  const RECT = '<rect class="turned" x="20" y="40" width="60" height="20"/>'
  const css = '.turned{transform:rotate(30deg);transform-origin:50px 50px}'
  const read = { 'class="turned"': 'transform="rotate(30 50 50)"' }

  test('moves, turns and grows as its style places it', () => {
    const { change } = setup(RECT, VIEW, { css, read })
    expect(change('rect', { x: 30 })).toContain('style="translate: 10px 0px;"/>')
    expect(change('rect', { x: 20 })).toBe(
      '<rect class="turned" x="20" y="40" width="60" height="20" style="translate: none;"/>'
    )
    expect(change('rect', { rotation: 45 })).toContain('transform: rotate(45deg);"/>')
    const wide = { x: 10, width: 80 }
    expect(change('rect', wide)).toContain('x="10" y="40" width="80" height="20"')
  })

  test('grows about its own middle when it is turned about that', () => {
    const style = 'style="transform:rotate(90deg);transform-box:fill-box;transform-origin:center"'
    const { change, layer } = setup(`<rect x="20" y="40" width="60" height="20" ${style}/>`, VIEW, {
      read: { [style]: 'transform="rotate(90 50 50)"' }
    })
    expect(placed(layer('rect'))).toEqual([20, 40, 60, 20, 90])
    // Its left side, which is drawn at the top, stays.
    expect(change('rect', { x: 10, y: 50, width: 80 })).toContain('x="20" y="40" width="80"')
  })

  test('turns by its style alone where `rotate` and `scale` did', () => {
    const style = 'style="rotate:30deg;scale:2;transform-origin:50% 50%"'
    const { change } = setup(`<path d="M40 40h20v20h-20z" ${style}/>`, VIEW, {
      read: { [style]: 'transform="translate(50 50) rotate(30) scale(2) translate(-50 -50)"' }
    })
    const code = change('path', { rotation: 0 })
    expect(code).toContain('rotate:none;scale:none')
    expect(code).toContain('transform:matrix(2, 0, 0, 2, 0, 0)')
  })

  test('leaves what is in a group that a style turns to be moved along its sides', () => {
    const group = `<g class="turned"><rect x="20" y="40" width="60" height="20"/><path d="M0 0h9v9z"/></g>`
    const { change, layer } = setup(group, VIEW, { css, read })
    expect([layer('g').rotation, layer('rect').rotation].map(Math.round)).toEqual([30, 0])
    expect(change('rect', { x: layer('rect').x + 10 })).toContain(
      '<rect x="30" y="40" width="60" height="20"/>'
    )
  })
})
