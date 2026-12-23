import { describe, expect, test } from 'bun:test'

import { setupDrawing } from '#core-tests/helpers/drawn-page'

import type { SceneNode } from '@kalka/scene-graph'

const VIEW = 'viewBox="0 0 100 100"'

/** The numbers that tell where a layer is and how it is turned. */
const placed = ({ x, y, width, height, rotation }: SceneNode) =>
  [x, y, width, height, rotation].map((value) => Math.round(value * 10) / 10)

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

  test('is upright around a skewed shape, and one without a turn', () => {
    const { layer } = setup(
      '<rect id="skewed" width="20" height="20" transform="skewX(45)"/><path id="plain" d="M10 10h20v5z"/>'
    )
    expect(placed(layer('skewed'))).toEqual([0, 0, 40, 20, 0])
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
    expect(placed(copy()).slice(2)).toEqual([20, 10, 90])
    const middle = ({ x, y, width, height }: SceneNode) => {
      const group = layer('turned')
      return [group.x + x + width / 2, group.y + y + height / 2].map(Math.round)
    }
    expect(middle(copy())).toEqual([55, 10])
    edit(() => editor.updateNodeWithUndo(layer('x').id, { x: 10, rotation: 45 }, 'Edit'))
    expect(copy().rotation).toBeCloseTo(135)
    expect(middle(copy())).toEqual([55, 20])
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

  test('leaves what is in a group that a style turns to be moved on the screen', () => {
    const group = `<g class="turned"><rect x="20" y="40" width="60" height="20"/><path d="M0 0h9v9z"/></g>`
    const { change, layer } = setup(group, VIEW, { css, read })
    const { x, y } = layer('rect')
    const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]
    // Ten units along its own first side.
    expect(change('rect', { x: x + 10 * cos, y: y + 10 * sin })).toContain(
      '<rect x="30" y="40" width="60" height="20"/>'
    )
  })
})
