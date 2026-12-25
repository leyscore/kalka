import { describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { imageDescription, pageDetails, siteDetails } from '@kalka/scene-graph'

describe('launch details', () => {
  test('are one step to undo each, and none when they already say so', () => {
    const editor = createEditor()
    const { graph } = editor
    const screen = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Home' })
    const said = () => [siteDetails(graph), pageDetails(getNodeOrThrow(graph, screen.id))]
    editor.setSiteDetails({ name: 'Acme' })
    editor.setPageDetails(screen.id, { title: 'Bikes' })
    editor.setPageDetails(screen.id, { title: ' Bikes ', description: '' })
    expect(said()).toEqual([{ name: 'Acme' }, { title: 'Bikes' }])
    editor.undoAction()
    expect(said()).toEqual([{ name: 'Acme' }, {}])
    editor.undoAction()
    expect(said()).toEqual([{}, {}])
    editor.redoAction()
    expect(said()).toEqual([{ name: 'Acme' }, {}])
  })
})

/** An editor on a page kept as its code, which is this one image. */
async function writtenImage(attributes: string) {
  const editor = createEditor()
  const { graph } = editor
  const figma = new FigmaAPI(graph)
  const write = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))
  const src =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  await write.execute(figma, {
    html: `<main style="width: 600px"><img ${attributes} src="${src}" width="60" height="60"></main>`
  })
  const artboard = expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
  const [{ id }] = graph.getChildren(artboard.id)
  return {
    editor,
    id,
    code: () => expectDefined(graph.getNode(artboard.id)?.written).html,
    description: () => imageDescription(getNodeOrThrow(graph, id))
  }
}

describe('the description of an image of a page kept as its code', () => {
  test('is read from it', async () => {
    expect((await writtenImage('alt="A bike"')).description()).toBe('A bike')
    expect((await writtenImage('alt=""')).description()).toBe('')
    expect((await writtenImage('')).description()).toBeUndefined()
  })

  test('is written in it, and undone with the change', async () => {
    const { code, description, editor, id } = await writtenImage('alt="A bike"')
    const before = code()
    editor.setImageDescription(id, 'A "red" bike')
    expect(code()).toMatch(/alt=("A &quot;red&quot; bike"|'A "red" bike')/)
    editor.setImageDescription(id, '')
    expect(code()).toContain('alt=""')
    editor.undoAction()
    editor.undoAction()
    expect(code()).toBe(before)
    expect(description()).toBe('A bike')
  })
})
