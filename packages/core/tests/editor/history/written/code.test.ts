import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { paintOf } from '#core-tests/helpers/sketch'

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
  setKeepsWrittenHTML(false)
  const daily = graph.createNode('TEXT', artboard.id, {
    text: 'Open daily',
    styleRuns: [{ start: 5, length: 5, style: { fontWeight: 700 } }],
    writtenElement: paragraph.writtenElement
  })
  setKeepsWrittenHTML(true)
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

  test('keep what the element is under the pointer', async () => {
    const { editor, code, card } = await setup()
    editor.graph.updateNode(card.id, {
      fills: [paintOf({ r: 0, g: 0, b: 1, a: 1 })]
    })
    expect(code()).toContain('.card:hover { background: red !important; }')
    editor.graph.updateNode(card.id, { opacity: 0.5 })
    expect(code()?.match(/!important/g)).toHaveLength(1)
  })

  test('leave a hover that says something else alone, and give one back when undone', async () => {
    const { editor, code, card } = await setup()
    editor.select([card.id])
    editor.setOpacity(0.5)
    expect(code()).not.toContain('!important')
    editor.updateNodeWithUndo(card.id, {
      fills: [paintOf({ r: 0, g: 0, b: 1, a: 1 })]
    })
    expect(code()).toContain('!important')
    editor.undo.undo()
    expect(code()).not.toContain('!important')
    editor.undo.undo()
    expect(code()).toBe(PAGE)
  })

  test('hide an element, and show it again as it was', async () => {
    const { editor, code, card, title } = await setup()
    editor.updateNodeWithUndo(card.id, { visible: false })
    expect(code()).toContain('style="border-radius: 4px; display: none !important"')
    editor.updateNodeWithUndo(card.id, { visible: true })
    expect(code()).toBe(PAGE)
    editor.undo.undo()
    editor.undo.undo()
    expect(code()).toBe(PAGE)
    editor.graph.updateNode(title.id, { visible: false })
    expect(code()).toMatch(/<h1[^>]*display: none !important/)
  })

  test('of how a hidden element lays out what is in it do not bring it back', async () => {
    const { editor, code, card } = await setup()
    editor.graph.updateNode(card.id, { layoutMode: 'HORIZONTAL' })
    expect(code()).toContain('display: flex')
    editor.graph.updateNode(card.id, { visible: false })
    editor.graph.updateNode(card.id, { layoutMode: 'VERTICAL' })
    expect(code()).toMatch(/flex-direction: column[^"]*; display: none !important"/)
    editor.graph.updateNode(card.id, { visible: true })
    expect(code()).toContain('display: flex')
    expect(code()).not.toContain('none')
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

  test('take a deleted layer out, and undo puts it back', async () => {
    const { editor, code, card } = await setup()
    editor.select([card.id])
    editor.deleteSelected()
    expect(code()).toBe(
      PAGE.replace('  <div class="card" style="border-radius: 4px"><h1>Bread</h1></div>\n', '')
    )
    editor.undo.undo()
    expect(code()).toBe(PAGE)
    editor.undo.redo()
    expect(code()).not.toContain('Bread')
  })

  test('write a duplicated layer as the one it copies', async () => {
    const { editor, code, card } = await setup()
    editor.select([card.id])
    editor.duplicateSelected()
    const element = '<div class="card" style="border-radius: 4px"><h1>Bread</h1></div>'
    expect(code()?.split('<h1>Bread</h1>')).toHaveLength(3)
    expect(code()).toContain('<!-- The home page -->')
    const copy = expectDefined(editor.graph.getNode([...editor.state.selectedIds][0]))
    expect(copy.writtenElement).not.toBe(card.writtenElement)
    const [title] = editor.graph.getChildren(copy.id)
    editor.graph.updateNode(title.id, { text: 'Rye' })
    expect(code()).toContain(element)
    expect(code()).toContain('<h1>Rye</h1>')
    editor.undo.undo()
    expect(code()).toContain(element)
    expect(code()).not.toContain('Rye')
  })

  test('write a new layer where it stands among the others', async () => {
    const { editor, code, card, artboard } = await setup()
    const added = editor.graph.createNode('TEXT', artboard, { text: 'New' })
    editor.graph.insertChildAt(added.id, artboard, 1)
    await Promise.resolve()
    const html = code() ?? ''
    expect(html).toMatch(/<\/div>\n {2}<span style="[^"]+">New<\/span>\n {2}<p>/)
    editor.graph.updateNode(added.id, { text: 'Newer' })
    expect(code()).toContain('>Newer</span>')
    expect(card.writtenElement).not.toBeNull()
  })

  test('move an element with its layer', async () => {
    const { editor, code, card, artboard } = await setup()
    editor.graph.reorderChild(card.id, artboard, 9)
    await Promise.resolve()
    const element = '<div class="card" style="border-radius: 4px"><h1>Bread</h1></div>'
    expect(code()).toContain(`<p>Open <b>daily</b></p>\n  ${element}`)
    expect(code()?.split(element)).toHaveLength(2)
  })

  test('wrap elements when their layers are framed, and unwrap them', async () => {
    const { editor, code, card } = await setup()
    editor.select([card.id])
    editor.groupSelected()
    const element = '<div class="card" style="border-radius: 4px"><h1>Bread</h1></div>'
    expect(code()).toMatch(/<div style="[^"]+">\s*<div class="card"/)
    editor.ungroupSelected()
    expect(code()?.split('<h1>')).toHaveLength(2)
    expect(code()?.match(/<div/g)).toHaveLength(1)
    editor.undo.undo()
    editor.undo.undo()
    expect(code()).toContain(element)
    expect(code()).toBe(PAGE)
  })

  test('of a size leave the background and the color as they are written', async () => {
    const { editor, code, card } = await setup()
    const colors = 'background: #fed7aa; color: #7c2d12'
    editor.graph.updateNode(card.id, { style: { background: '#fed7aa', color: '#7c2d12' } })
    expect(code()).toContain(colors)
    editor.graph.updateNode(card.id, { width: 321 })
    expect(code()).toContain(colors)
    expect(code()).toContain('width: 321px')
  })

  test('of a fill replace the background and leave the color', async () => {
    const { editor, code, card } = await setup()
    editor.graph.updateNode(card.id, { style: { background: '#fed7aa', color: '#7c2d12' } })
    const color = { r: 0, g: 0, b: 1, a: 1 }
    const fill = { type: 'SOLID', color, opacity: 1, visible: true, blendMode: 'NORMAL' } as const
    editor.graph.updateNode(card.id, { fills: [fill] })
    expect(code()).toContain('background-color: #0000FF')
    expect(code()).toContain('color: #7c2d12')
    expect(code()).not.toContain('background: #fed7aa')
  })

  test('that group layers place the group from the element it is in', async () => {
    const { editor, code, card } = await setup()
    editor.graph.updateNode(card.id, { width: 200, height: 80 })
    editor.select([card.id])
    editor.groupSelected()
    expect(code()).toMatch(/<main style="[^"]*position: relative/)
    expect(code()).toMatch(/<div class="card" style="[^"]*width: 200px[^"]*position: absolute/)
    editor.groupSelected()
    expect(code()?.match(/position: relative/g)).toHaveLength(1)
  })
})
