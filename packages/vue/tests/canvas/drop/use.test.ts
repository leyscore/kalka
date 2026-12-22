import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import { dropLibraryAsset, filterCanvasFiles } from '#vue/canvas/drop/use'

afterEach(strikeStages)

test('of the files dropped, the canvas takes the images, in their order', () => {
  const mark = new File(['<svg/>'], 'mark.svg', { type: 'image/svg+xml' })
  const notes = new File(['notes'], 'notes.txt', { type: 'text/plain' })
  const photo = new File(['png'], 'photo.png', { type: 'image/png' })
  // Some systems give no type.
  const unnamed = new File(['<svg/>'], 'mark.SVG')
  expect(filterCanvasFiles([mark, notes, photo, unnamed])).toEqual([mark, photo, unnamed])
})

describe('a component of a library dropped on the canvas', () => {
  test('is brought into the document, and an instance is centred where it fell', async () => {
    const s = setStage({ button: ['COMPONENT', [0, 0, 40, 20]] })
    const asked: string[] = []
    const made = await dropLibraryAsset(s.editor, 'kit:button', { x: 300, y: 200 }, async (key) => {
      asked.push(key)
      return s.id('button')
    })
    expect(asked).toEqual(['kit:button'])
    expect(s.editor.graph.getNode(made ?? '')).toMatchObject({
      type: 'INSTANCE',
      componentId: s.id('button'),
      x: 280,
      y: 190
    })
  })

  test('leaves nothing when it cannot be brought in', async () => {
    const s = setStage()
    const made = await dropLibraryAsset(s.editor, 'kit:gone', { x: 0, y: 0 }, async () => null)
    expect(made).toBeNull()
    expect(s.outline()).toBe('')
  })
})
