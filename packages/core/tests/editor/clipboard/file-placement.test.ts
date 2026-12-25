import { describe, expect, test } from 'bun:test'

import { at, doAndUndo, frame, stage } from '#core-tests/helpers/stage'

const svg = (width: number, height: number, inside = `<rect width="5" height="5"/>`) =>
  `<svg viewBox="0 0 ${width} ${height}">${inside}</svg>`
const file = (name: string, content: string, type = 'image/svg+xml') =>
  new File([content], name, { type })

function empty() {
  const drawn = stage([])
  const { editor, page } = drawn
  return {
    ...drawn,
    layers: () => editor.graph.getChildren(page),
    /** Names, places and selection, which undo and redo have to bring back together. */
    look: () =>
      editor.graph
        .getChildren(page)
        .map(({ id, name, x, y }) => [name, x, y, editor.state.selectedIds.has(id)])
  }
}

describe('files dropped on the canvas', () => {
  test('go side by side around the point, in one step', async () => {
    const { editor, look } = empty()
    await editor.placeFiles([file('mark.svg', svg(40, 20)), file('dot.svg', svg(20, 10))], 200, 100)
    const placed = look()
    expect(placed.map(([name, x, , selected]) => [name, x, selected])).toEqual([
      ['mark', 160, true],
      ['dot', 220, true]
    ])
    expect(editor.undo.undoLabel).toBe('Place files')
    editor.undoAction()
    expect([look(), editor.state.selectedIds.size]).toEqual([[], 0])
    editor.redoAction()
    expect(look()).toEqual(placed)
  })

  test('are all left out when one cannot be read', async () => {
    const { editor, layers } = empty()
    const broken = file('broken.svg', '')
    broken.text = () => Promise.reject(new Error('the disk was removed'))
    const placing = editor.placeFiles([file('mark.svg', svg(40, 20)), broken], 0, 0)
    await expect(placing).rejects.toThrow('the disk was removed')
    expect([layers(), editor.undo.canUndo]).toEqual([[], false])
  })

  test('tell whether anything was placed, and take the name of the step', async () => {
    const { editor } = empty()
    const notes = file('notes.txt', 'words', 'text/plain')
    expect(await editor.placeFiles([notes], 0, 0)).toBe(false)
    expect(
      await editor.placeFiles([file('a.svg', svg(9, 9))], 0, 0, { label: 'Generate image' })
    ).toBe(true)
    expect(editor.undo.undoLabel).toBe('Generate image')
  })

  test('are known for SVG by their name when their type is not told', async () => {
    const { editor, layers } = empty()
    await editor.placeFiles([file('Logo.SVG', svg(10, 10), '')], 50, 50)
    expect(layers()).toMatchObject([{ name: 'Logo', type: 'FRAME' }])
  })
})

describe('SVG code that is pasted', () => {
  const badge = svg(40, 20, '<g id="dot"><circle cx="10" cy="10" r="10"/></g>')

  test('becomes layers centred on the point, in one step', async () => {
    const { editor, layers, look, stack, result } = empty()
    const code = `<?xml version="1.0"?>\n${badge.replace('<svg', '<svg id="badge"')}`
    expect(await editor.pasteSVG(code, 200, 100)).toBe(true)
    expect(look()).toEqual([['badge', 180, 90, true]])
    expect(result().type).toBe('FRAME')
    expect(stack()).toMatchObject([['badge', [['dot', expect.anything()]]]])
    expect(editor.undo.undoLabel).toBe('Paste SVG')
    editor.undoAction()
    expect(layers()).toEqual([])
    doAndUndo(editor, look, () => editor.redoAction())
  })

  test('takes the name and the history label of what made it, on no white', async () => {
    const { editor, look, result } = empty()
    await editor.pasteSVG(badge, 200, 100, {
      name: 'A red dot',
      label: 'Generate SVG',
      transparent: true
    })
    expect(result().fills).toEqual([])
    expect(look()).toEqual([['A red dot', 180, 90, true]])
    expect(editor.undo.undoLabel).toBe('Generate SVG')
  })

  test.each(['<p>not a drawing</p>', 'an <svg> in a sentence'])('is not %s', async (text) => {
    const { editor, layers } = empty()
    expect(await editor.pasteSVG(text, 0, 0)).toBe(false)
    expect(layers()).toEqual([])
  })
})

describe('a drawing that is to stay in view', () => {
  const badge = svg(40, 20)
  const place = async (look: Parameters<typeof frame>[1], x: number, y: number) => {
    const { editor, page, id, result, select } = stage([frame('card', look)])
    select('card')
    await editor.pasteSVG(badge, x, y, { inView: true })
    const { parentId, ...drawn } = result()
    const spot = editor.graph.getAbsolutePosition(drawn.id)
    return { into: parentId === id('card') ? 'card' : parentId === page && 'page', ...spot }
  }

  test('goes in the selected frame that has room for it there', async () => {
    expect(await place(at(100, 100, 200, 200), 200, 200)).toEqual({ into: 'card', x: 180, y: 190 })
  })

  test.each([
    ['cut it off', at(100, 100, 200, 200), 110, 200],
    ['be elsewhere', at(100, 100, 200, 200), 900, 900],
    ['place it itself', { ...at(0, 0, 900, 900), layoutMode: 'VERTICAL' as const }, 200, 200]
  ])('goes on the page when that frame would %s', async (_, look, x, y) => {
    expect(await place(look, x, y)).toEqual({ into: 'page', x: x - 20, y: y - 10 })
  })
})
