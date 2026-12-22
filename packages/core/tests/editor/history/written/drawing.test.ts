import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import { setKeepsWrittenHTML, writtenSource, type SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { addDrawing } from '#core/tools/html/drawing'

/** An editor on a page that is one `<svg>` of 100 by 100 pixels, with the layers it draws. */
function setup(inside: string, attributes = 'viewBox="0 0 100 100"') {
  const html = `<main><svg ${attributes}>${inside}</svg></main>`
  const editor = createEditor()
  const { graph } = editor
  setKeepsWrittenHTML(false)
  const written = { html }
  const source = expectDefined(writtenSource(written))
  const elements = source.elements(source.outline()[0].id)
  const idOf = (tag: string) => expectDefined(elements.find((it) => it.name === tag)).id
  const artboard = graph.createNode('FRAME', editor.state.currentPageId, {
    width: 100,
    height: 100,
    written,
    writtenElement: idOf('main')
  })
  const svg = graph.createNode('FRAME', artboard.id, {
    name: 'svg',
    width: 100,
    height: 100,
    writtenElement: idOf('svg')
  })
  const markup = source.marked(idOf('svg'), 'data-kalka-element')
  addDrawing(graph, svg.id, markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))
  setKeepsWrittenHTML(true)
  const code = () => expectDefined(graph.getNode(artboard.id)?.written).html
  const layer = (name: string, nth = 0): SceneNode =>
    expectDefined(
      graph
        .flattenTree(svg.id)
        .map(({ node }) => node)
        .filter((node) => node.name === name || node.text === name)
        .at(nth)
    )
  return {
    editor,
    svg,
    layer,
    inside: () => code().replace(/^<main><svg[^>]*>|<\/svg><\/main>$/g, ''),
    /** Makes an edit, tells what the SVG then holds, and checks that undo gives it all back. */
    edit(change: () => void): string {
      const was = code()
      change()
      const edited = code()
      editor.undoAction()
      expect(code()).toBe(was)
      editor.redoAction()
      expect(code()).toBe(edited)
      return edited.replace(/^<main><svg[^>]*>|<\/svg><\/main>$/g, '')
    }
  }
}

const RED = parseColor('#ff0000')
const solid = (color = RED, opacity = 1) =>
  ({ type: 'SOLID', color, opacity, visible: true }) as const

describe('the shapes of an SVG in a page', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('moves and resizes a shape by its own numbers', () => {
    const { editor, layer, edit } = setup(
      '<rect x="10" y="10" width="20" height="20" rx="4"/><circle cx=50 cy=50 r=10 /><line x1="0" y1="90" x2="40" y2="90" stroke="red"/><polygon points="60,60 80,60 70,80"/>'
    )
    const change = (name: string, changes: Partial<SceneNode>) =>
      edit(() => editor.updateNodeWithUndo(layer(name).id, changes, 'Edit'))
    expect(change('rect', { x: 15, width: 30 })).toStartWith(
      '<rect x="15" y="10" width="30" height="20" rx="4"/>'
    )
    expect(change('circle', { x: 45, y: 42 })).toContain('<circle cx="55" cy="52" r=10 />')
    expect(change('line', { y: 80 })).toContain('<line x1="0" y1="80" x2="40" y2="80" ')
    expect(change('polygon', { x: 62 })).toContain('<polygon points="62,60 82,60 72,80"/>')
    expect(change('rect', { cornerRadius: 8 })).toContain('rx="8"')
  })

  test('moves a path with one clean transform, and turns it about its middle', () => {
    const { editor, layer, edit } = setup('<path d="M10 10h20v20h-20z"/>')
    const change = (changes: Partial<SceneNode>) =>
      edit(() => editor.updateNodeWithUndo(layer('path').id, changes, 'Edit'))
    expect(change({ x: 14 })).toBe('<path d="M10 10h20v20h-20z" transform="translate(4)"/>')
    expect(change({ x: 15, y: 12 })).toBe('<path d="M10 10h20v20h-20z" transform="translate(5 2)"/>')
    expect(change({ x: 10, y: 10 })).toBe('<path d="M10 10h20v20h-20z"/>')
    expect(change({ rotation: 45 })).toBe(
      '<path d="M10 10h20v20h-20z" transform="rotate(45 20 20)"/>'
    )
    expect(change({ x: 20 })).toBe(
      '<path d="M10 10h20v20h-20z" transform="translate(10) rotate(45 20 20)"/>'
    )
    expect(change({ rotation: 0 })).toBe('<path d="M10 10h20v20h-20z" transform="translate(10)"/>')
    expect(change({ width: 40 })).toContain('d="M10 10h40v20h-40z"')
  })

  test('writes in the units of the viewBox', () => {
    const { editor, layer, edit } = setup(
      '<g transform="translate(1 1)"><rect x="1" y="1" width="2" height="2" stroke="blue" stroke-width="1"/></g>',
      'viewBox="0 0 10 10"'
    )
    const { id, strokes } = layer('rect')
    expect(edit(() => editor.updateNodeWithUndo(id, { width: 25 }, 'Resize'))).toContain(
      '<g transform="translate(1 1)"><rect x="1" y="1" width="2.5" height="2" '
    )
    const thick = strokes.map((stroke) => ({ ...stroke, weight: 25 }))
    expect(edit(() => editor.updateNodeWithUndo(id, { strokes: thick }, 'Stroke'))).toContain(
      'stroke="blue" stroke-width="2.5"/>'
    )
  })

  test('a group that moves whole is moved by its transform, a shape in it by its own', () => {
    const { editor, layer, edit } = setup(
      '<g id="bars"><rect id="a" width="10" height="10"/><rect id="b" x="20" width="10" height="10"/></g>'
    )
    const bars = layer('bars').id
    expect(edit(() => editor.updateNodeWithUndo(bars, { x: 5, y: 5 }, 'Move'))).toBe(
      '<g id="bars" transform="translate(5 5)"><rect id="a" width="10" height="10"/><rect id="b" x="20" width="10" height="10"/></g>'
    )
    const { id, x } = layer('b')
    expect(edit(() => editor.updateNodeWithUndo(id, { x: x + 3 }, 'Move'))).toBe(
      '<g id="bars" transform="translate(5 5)"><rect id="a" width="10" height="10"/><rect id="b" x="23" width="10" height="10"/></g>'
    )
  })

  test('paints with attributes, or the style where that is what counts', () => {
    const { editor, layer, edit } = setup(
      '<rect width="9" height="9" fill="blue"/><circle r="9" style="fill: blue"/><path d="M0 0L9 9" stroke="blue"/>'
    )
    const paint = (name: string, changes: Partial<SceneNode>) =>
      edit(() => editor.updateNodeWithUndo(layer(name).id, changes, 'Paint'))
    expect(paint('rect', { fills: [solid()] })).toContain('height="9" fill="#FF0000"/>')
    expect(paint('rect', { fills: [solid(RED, 0.5)] })).toContain('fill-opacity="0.5"')
    expect(paint('rect', { fills: [] })).toContain('fill="none"')
    expect(paint('circle', { fills: [solid()] })).toContain('style="fill: #FF0000"')
    expect(paint('rect', { opacity: 0.4 })).toContain('opacity="0.4"')
    expect(paint('rect', { visible: false })).toContain('display="none"')
    expect(paint('path', { strokes: [] })).toContain('stroke="none"')
  })

  test('a gradient takes the place of the one the shape had', () => {
    const { editor, layer, edit } = setup(
      '<defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="50" height="50" fill="url(#g)"/><circle cx="70" cy="70" r="9"/>'
    )
    const [fill] = layer('rect').fills
    const stops = fill.gradientStops?.map((stop, at) => (at ? stop : { ...stop, color: parseColor('#00ff00') }))
    const changed = edit(() =>
      editor.updateNodeWithUndo(layer('rect').id, { fills: [{ ...fill, gradientStops: stops }] }, 'Paint')
    )
    expect(changed).toContain('id="g"')
    expect(changed).toContain('#00FF00')
    expect(changed).toContain('fill="url(#g)"')
    expect(changed.match(/<linearGradient/g)).toHaveLength(1)
    const other = edit(() =>
      editor.updateNodeWithUndo(layer('circle').id, { fills: [fill] }, 'Paint')
    )
    expect(other).toContain('fill="url(#gradient-1)"')
    expect(other.match(/<linearGradient/g)).toHaveLength(2)
  })

  test('types in a text and sets its type', () => {
    const { editor, layer, edit } = setup('<text x="10" y="50" font-size="12">Sales</text>')
    const { id } = layer('text')
    const change = (changes: Partial<SceneNode>) =>
      edit(() => editor.updateNodeWithUndo(id, changes, 'Edit'))
    expect(change({ text: 'Costs' })).toBe('<text x="10" y="50" font-size="12">Costs</text>')
    expect(change({ fontSize: 20, fontWeight: 700 })).toBe(
      '<text x="10" y="50" font-size="20" font-weight="700">Costs</text>'
    )
    expect(change({ x: layer('text').x + 5 })).toContain('<text x="15" y="50"')
  })

  test('duplicates, deletes, groups and orders shapes', () => {
    const { editor, svg, layer, edit, inside } = setup(
      '<rect id="a" width="10" height="10"/><circle id="b" cx="50" cy="50" r="5"/>'
    )
    const copy = edit(() => {
      editor.select([layer('a').id])
      editor.duplicateSelected()
    })
    expect(copy.match(/<rect/g)).toHaveLength(2)
    editor.undoAction()
    editor.select([layer('a').id])
    expect(edit(() => editor.deleteSelected())).toBe('<circle id="b" cx="50" cy="50" r="5"/>')
    editor.undoAction()
    editor.select([layer('a').id, layer('b').id])
    const grouped = edit(() => editor.groupSelected())
    expect(grouped.replaceAll(/\s*\n\s*/g, '')).toBe(
      '<g><rect id="a" width="10" height="10"/><circle id="b" cx="50" cy="50" r="5"/></g>'
    )
    editor.undoAction()
    const ordered = edit(() => editor.reorderChildWithUndo(layer('a').id, svg.id, 1))
    expect(ordered.indexOf('circle')).toBeLessThan(ordered.indexOf('rect'))
    editor.undoAction()
    expect(inside()).toBe('<rect id="a" width="10" height="10"/><circle id="b" cx="50" cy="50" r="5"/>')
  })

  test('an ungrouped shape stays where the group had it', () => {
    const { editor, layer, edit } = setup(
      '<g transform="translate(10 20)"><rect width="10" height="10"/><path d="M20 0h5v5z"/></g>'
    )
    editor.select([layer('g').id])
    const edited = edit(() => editor.ungroupSelected())
    expect(edited).toContain('<rect width="10" height="10" x="10" y="20"/>')
    expect(edited).toContain('<path d="M20 0h5v5z" transform="translate(10 20)"/>')
    expect(edited).not.toContain('<g')
  })

  test('shapes follow their SVG as it grows, and its code keeps their numbers', () => {
    const { editor, svg, layer, edit } = setup(
      '<g transform="translate(10 0)"><rect width="10" height="10" stroke="red" stroke-width="2"/><circle cx="40" cy="40" r="5"/></g><text x="50" y="50" font-size="10">Hi</text>'
    )
    const place = () => {
      const { x, y, width, strokes } = layer('rect')
      return [layer('g').x, x, y, width, strokes[0].weight, layer('text').fontSize]
    }
    const before = place()
    const drawn = edit(() => editor.updateNodeWithUndo(svg.id, { width: 200, height: 200 }))
    expect(drawn).toBe(
      '<g transform="translate(10 0)"><rect width="10" height="10" stroke="red" stroke-width="2"/><circle cx="40" cy="40" r="5"/></g><text x="50" y="50" font-size="10">Hi</text>'
    )
    expect(place()).toEqual(before.map((value) => value * 2))
    // A shape edited since is written in the numbers of the `viewBox`.
    const { id, x } = layer('rect')
    expect(edit(() => editor.updateNodeWithUndo(id, { x: x + 10 }))).toContain(' x="5"')
    editor.undoAction()
    editor.undoAction()
    expect(place()).toEqual(before)
  })

  test('takes the shapes it draws, and nothing from outside', () => {
    const { editor, svg, layer } = setup('<rect width="10" height="10"/><g><path d="M0 0h5v5z"/></g>')
    const page = editor.state.currentPageId
    const box = editor.graph.createNode('RECTANGLE', page, { width: 5, height: 5 })
    const [rect, group] = [layer('rect').id, layer('g').id]
    expect(editor.acceptsChildren(svg.id)).toBe(false)
    expect(editor.acceptsChildren(svg.id, [box.id])).toBe(false)
    expect(editor.acceptsChildren(group, [rect])).toBe(true)
    expect(editor.acceptingParent(page, [rect])).toBe(svg.id)
    expect(editor.acceptingParent(svg.id, [box.id])).not.toBe(svg.id)
    expect(editor.movingLayer(rect)).toBe(rect)
  })

  test('a turned rectangle keeps its angle, and grows along its own sides', () => {
    const { editor, layer, edit } = setup(
      '<g transform="rotate(30 50 50)"><rect x="40" y="40" width="20" height="10"/><path d="M0 0h1v1z"/></g>'
    )
    const rect = layer('rect')
    expect(rect.type).toBe('RECTANGLE')
    expect([rect.rotation, rect.width, rect.height].map(Math.round)).toEqual([30, 20, 10])
    const { id, x, y } = rect
    const turned = edit(() => editor.updateNodeWithUndo(id, { rotation: 0 }))
    expect(turned).toMatch(/<rect [^>]*transform="[^"]*rotate\(-30/)
    editor.undoAction()
    // The corner it grows from stays, so its middle moves along both sides.
    const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]
    const grown = { width: 30, x: x + 5 * cos - 5, y: y + 5 * sin }
    expect(edit(() => editor.updateNodeWithUndo(id, grown))).toContain(
      '<rect x="40" y="40" width="30" height="10"/>'
    )
  })
})
