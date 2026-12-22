import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { setKeepsWrittenHTML } from '@kalka/scene-graph'

const PAGE = `<!-- The home page -->
<style>
  .card { padding: 24px; background: #eee; }
  .card:hover { background: red; }
</style>
<main>
  <div class="card" style="border-radius: 4px"><h1>Bread</h1></div>
  <p>Open <b>daily</b></p>
</main>
`

/** An editor on a page written as `PAGE`, with its code and its layers by name or text. */
async function setup() {
  const editor = createEditor()
  const { graph } = editor
  const write = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))
  await write.execute(new FigmaAPI(graph), { html: PAGE })
  const artboard = expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
  const layer = (matches: (name: string, text: string) => boolean) =>
    expectDefined(
      graph.flattenTree(artboard.id).find(({ node }) => matches(node.name, node.text))?.node
    )
  return {
    editor,
    code: () => graph.getNode(artboard.id)?.written?.html,
    card: layer((name) => name === 'card' || name === 'div'),
    title: layer((_name, text) => text === 'Bread')
  }
}

describe('edits of a page written as HTML', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('go into the style of the element, and nothing else changes', async () => {
    const { editor, code, card } = await setup()
    editor.select([card.id])
    editor.setOpacity(0.5)
    expect(code()).toBe(
      PAGE.replace('style="border-radius: 4px"', 'style="border-radius: 4px; opacity: 0.5"')
    )
  })

  test('are undone to the character, and redone', async () => {
    const { editor, code, card } = await setup()
    editor.select([card.id])
    editor.setOpacity(0.5)
    const edited = code()
    editor.undo.undo()
    expect(code()).toBe(PAGE)
    editor.undo.redo()
    expect(code()).toBe(edited)
  })

  test('change the text of an element that holds only text', async () => {
    const { editor, code, title } = await setup()
    editor.graph.updateNode(title.id, { text: 'Bread & butter' })
    expect(code()).toBe(PAGE.replace('>Bread<', '>Bread &amp; butter<'))
  })

  test('leave the code alone when layout only measures a layer', async () => {
    const { editor, code, card } = await setup()
    editor.graph.withLayoutMutations(() => editor.graph.updateNode(card.id, { width: 321 }))
    expect(code()).toBe(PAGE)
  })
})
