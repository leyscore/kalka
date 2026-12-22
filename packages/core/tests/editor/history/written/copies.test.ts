import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { setupDrawing } from '#core-tests/helpers/drawn-page'

import { setKeepsWrittenHTML, type SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

/** A symbol of 10 units drawn 40 and 20 pixels wide, and a square drawn once more. */
const ICONS =
  '<symbol id="icon" viewBox="0 0 10 10"><path d="M2 2h6v6z" fill="none" stroke="red" stroke-width="1"/></symbol>' +
  '<rect id="square" y="80" width="10" height="10" fill="gold"/>' +
  '<use id="large" href="#icon" width="40" height="40"/><use id="small" href="#icon" x="50" width="20" height="20"/>' +
  '<use id="again" href="#square" x="30"/>'

function setup() {
  const drawing = setupDrawing(ICONS)
  const { editor, layer } = drawing
  /** The layer of what a `<use>` draws. */
  const drawnBy = (name: string): SceneNode => editor.graph.getChildren(layer(name).id)[0]
  const place = ({ x, y, width, height }: SceneNode) => [x, y, width, height].map(Math.round)
  return { ...drawing, drawnBy, place }
}

describe('what `<use>` draws in an SVG of a page', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('takes a stroke in the units it is written in, and every copy follows', () => {
    const { editor, edit, drawnBy } = setup()
    const { id, strokes } = drawnBy('large')
    expect(strokes[0].weight).toBeCloseTo(4)
    const thick = strokes.map((stroke) => ({ ...stroke, weight: 8, color: parseColor('#00f') }))
    expect(edit(() => editor.updateNodeWithUndo(id, { strokes: thick }, 'Stroke'))).toContain(
      '<path d="M2 2h6v6z" fill="none" stroke="#0000FF" stroke-width="2"/></symbol>'
    )
    expect(drawnBy('small').strokes[0]).toMatchObject({ weight: 4, color: parseColor('#00f') })
    editor.undoAction()
    expect(drawnBy('small').strokes[0]).toMatchObject({ weight: 2, color: parseColor('#f00') })
  })

  test('moves with the shape it repeats', () => {
    const { editor, edit, layer, place } = setup()
    const { id } = layer('square')
    const code = edit(() => editor.updateNodeWithUndo(id, { x: 5, width: 20 }, 'Resize'))
    expect(code).toContain('<rect id="square" y="80" width="20" height="10" fill="gold" x="5"/>')
    expect(place(layer('again'))).toEqual([35, 80, 20, 10])
    editor.undoAction()
    expect(place(layer('again'))).toEqual([30, 80, 10, 10])
  })

  test('stays when the shape it repeats is deleted', () => {
    const { editor, edit, layer } = setup()
    const code = edit(() => {
      editor.select([layer('square').id])
      editor.deleteSelected()
    })
    expect(code).toStartWith(
      '<defs><rect id="square" y="80" width="10" height="10" fill="gold"/></defs>'
    )
    expect(code).toContain('<use id="again" href="#square" x="30"/>')
  })

  test('goes whole, and leaves the others what they draw', () => {
    const { editor, edit, drawnBy } = setup()
    const code = edit(() => {
      editor.select([drawnBy('large').id])
      editor.deleteSelected()
    })
    expect(code).toBe(ICONS.replace('<use id="large" href="#icon" width="40" height="40"/>', ''))
  })

  test('is written once more by its `<use>` alone', () => {
    const { editor, edit, layer } = setup()
    const code = edit(() => {
      editor.select([layer('small').id])
      editor.duplicateSelected()
    })
    expect(code.match(/<path/g)).toHaveLength(1)
    expect(code.match(/href="#icon"/g)).toHaveLength(3)
  })
})
