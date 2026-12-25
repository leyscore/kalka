import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { paintOf } from '#core-tests/helpers/sketch'
import { toUint8Array } from 'js-base64'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import type { Fill } from '@kalka/scene-graph'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** A PNG of one pixel, with a byte after its end that makes each one another picture. */
const png = (extra: number) => Uint8Array.from([...toUint8Array(PNG), extra])

/** An editor on a page that is this one element, and what an edit of its fills leaves in the code. */
async function setup(element: string) {
  const editor = createEditor()
  const { graph } = editor
  const html = `<main style="width: 600px">${element}</main>`
  const write = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))
  await write.execute(new FigmaAPI(graph), { html })
  const artboard = expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
  const [layer] = graph.getChildren(artboard.id)
  const code = () => expectDefined(graph.getNode(artboard.id)?.written).html
  return {
    editor,
    layer,
    fill(...fills: Fill[]): string {
      const was = code()
      editor.updateNodeWithUndo(layer.id, { fills })
      const edited = code()
      editor.undoAction()
      expect(code()).toBe(was)
      editor.redoAction()
      expect(code()).toBe(edited)
      return edited
    }
  }
}

describe('a picture given to a layer of a page', () => {
  test('is the background of an empty element, which the code names', async () => {
    const { editor, fill } = await setup(
      '<div style="width: 600px; height: 300px; background: #eee"></div>'
    )
    const boat = editor.coveringImage(png(1))
    const code = fill(boat)
    expect(code).toContain(`kalka-image:${boat.imageHash}`)
    expect(code).toMatch(/background-size: cover/)
    expect(code).not.toContain('data:')
    expect(code).not.toContain('object-fit')

    const hill = editor.coveringImage(png(2))
    const replaced = fill(hill)
    expect(replaced).toContain(`kalka-image:${hill.imageHash}`)
    expect(replaced).not.toContain(`${boat.imageHash}`)
  })

  test('gives way to a color', async () => {
    const { editor, fill } = await setup(
      '<div style="width: 600px; height: 300px; background: #eee"></div>'
    )
    fill(editor.coveringImage(png(1)))
    const code = fill(paintOf({ r: 1, g: 0, b: 0, a: 1 }))
    expect(code).toMatch(/background(-color)?: (#ff0000|red|rgb)/i)
    expect(code).not.toContain('kalka-image')
  })

  test('takes the place of the one an <img> shows', async () => {
    const { editor, fill } = await setup(
      '<img src="https://x.test/a.png" srcset="https://x.test/b.png 2x" alt="Boat" style="width: 100px; height: 80px">'
    )
    const boat = editor.coveringImage(png(1))
    const code = fill(boat)
    expect(code).toContain(`src="kalka-image:${boat.imageHash}"`)
    expect(code).toContain('alt="Boat"')
    expect(code).not.toContain('x.test')
    expect(code).not.toContain('background-image')
  })
})
