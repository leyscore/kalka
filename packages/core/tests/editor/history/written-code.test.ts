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
  // A browser reads the paragraph as one text, which reading without one does not.
  const paragraph = layer((name) => name === 'p')
  const daily = graph.createNode('TEXT', artboard.id, {
    text: 'Open daily',
    styleRuns: [{ start: 5, length: 5, style: { fontWeight: 700 } }],
    writtenElement: paragraph.writtenElement
  })
  return {
    editor,
    artboard: artboard.id,
    code: () => graph.getNode(artboard.id)?.written?.html,
    card: layer((name) => name === 'card' || name === 'div'),
    daily,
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

  test('of a gesture are written once it ends, as one step', async () => {
    const { editor, code, card } = await setup()
    const preview = editor.beginNodePreview('Opacity')
    preview.update(card.id, { opacity: 0.8 })
    preview.update(card.id, { opacity: 0.5 })
    expect(code()).toBe(PAGE)
    preview.commit()
    expect(code()).toContain('border-radius: 4px; opacity: 0.5"')
    editor.undo.undo()
    expect(code()).toBe(PAGE)
    editor.undo.redo()
    expect(code()).toContain('opacity: 0.5')
  })

  test('of a gesture given up leave the code alone, also later', async () => {
    const { editor, code, card } = await setup()
    const preview = editor.beginNodePreview('Opacity')
    preview.update(card.id, { opacity: 0.5 })
    preview.cancel()
    expect(code()).toBe(PAGE)
    editor.graph.updateNode(card.id, { name: 'Loaf' })
    expect(code()).toBe(PAGE)
  })

  test('leave the code alone when its artboard moves on the page', async () => {
    const { editor, code, artboard } = await setup()
    editor.graph.updateNode(artboard, { x: 900, y: 40 })
    expect(code()).toBe(PAGE)
  })

  test('of words keep the markup among them', async () => {
    const { editor, code, daily } = await setup()
    editor.graph.updateNode(daily.id, {
      text: 'Open all daily',
      styleRuns: [{ start: 9, length: 5, style: { fontWeight: 700 } }]
    })
    expect(code()).toBe(PAGE.replace('Open ', 'Open all '))
  })

  test('of how some letters look are written on those letters', async () => {
    const { editor, code, daily, title } = await setup()
    const runs = daily.styleRuns
    editor.graph.updateNode(daily.id, {
      styleRuns: [{ start: 0, length: 4, style: { italic: true } }, ...runs]
    })
    const italic = PAGE.replace('Open', '<span style="font-style: italic">Open</span>')
    expect(code()).toBe(italic)
    editor.graph.updateNode(title.id, { text: 'Rye' })
    editor.graph.updateNode(daily.id, { styleRuns: runs })
    expect(code()).toBe(PAGE.replace('Bread', 'Rye'))
  })

  test('that break a line write the words again', async () => {
    const { editor, code, title } = await setup()
    editor.graph.updateNode(title.id, { text: 'Bread\nRye' })
    expect(code()).toBe(PAGE.replace('Bread', 'Bread<br>Rye'))
  })

  test('that empty a text leave the ones after it to be typed in', async () => {
    const { editor, code, daily, title } = await setup()
    editor.graph.updateNode(title.id, { text: '' })
    editor.graph.updateNode(daily.id, {
      text: 'Open late',
      styleRuns: [{ start: 5, length: 4, style: { fontWeight: 700 } }]
    })
    editor.graph.updateNode(title.id, { text: 'Rye' })
    expect(code()).toBe(
      PAGE.replace('Bread', 'Rye').replace('Open <b>daily</b>', 'Open <b>late</b>')
    )
  })
})
