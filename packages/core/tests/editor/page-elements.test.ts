import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { readingWritten, type SceneNode } from '@kalka/scene-graph'

/** An editor on a page written as `html`, and its code and layers by tag. */
async function setup(html: string) {
  const editor = createEditor()
  const { graph } = editor
  const write = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))
  await write.execute(new FigmaAPI(graph), { html: `<main>${html}</main>` })
  const artboard = expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
  const layers = () => graph.flattenTree(artboard.id).map(({ node }) => node)
  return {
    editor,
    layers,
    code: () => graph.getNode(artboard.id)?.written?.html.replace(/^<main>|<\/main>$/g, ''),
    layer: (name: string, nth = 0) =>
      expectDefined(
        layers()
          .filter((node) => node.name === name || node.text === name)
          .at(nth)
      )
  }
}

const TABLE =
  '<table><thead><tr><th>Loaf</th><th>Price</th></tr></thead><tbody><tr><td>Rye</td><td>4</td></tr><tr><td>Oat</td><td>5</td></tr></tbody></table>'
const body = (rows: string) => TABLE.replace(/<tbody>.*<\/tbody>/, `<tbody>${rows}</tbody>`)
const RYE = '<tr><td>Rye</td><td>4</td></tr>'
const OAT = '<tr><td>Oat</td><td>5</td></tr>'

describe('elements of a page written as HTML', () => {
  test('a field takes attributes, a value and a tick', async () => {
    const { editor, code, layer } = await setup('<input name=city placeholder="Your city">')
    const { id } = layer('input')
    expect(editor.pageField(id)?.field).toMatchObject({ tag: 'input', type: 'text', value: '' })
    await editor.editPageField(id, { kind: 'value', value: 'Lyon "1"' })
    await editor.editPageField(id, { kind: 'attribute', name: 'required', value: '' })
    expect(code()).toBe(
      '<input name=city placeholder="Your city" value="Lyon &quot;1&quot;" required>'
    )
    editor.undoAction()
    editor.undoAction()
    expect(code()).toBe('<input name=city placeholder="Your city">')
  })

  test('typing in a field changes what it shows', async () => {
    const { editor, code, layer } = await setup(
      '<input placeholder="City"><input value="Lyon"><textarea>One</textarea><select><option>Rye<option selected>Oat</select>'
    )
    // A browser reads what a field shows as a text in it, which reading without one does not.
    const type = (field: SceneNode, was: string, now: string) => {
      let text = ''
      readingWritten(editor.graph, () => {
        for (const { id } of editor.graph.getChildren(field.id)) editor.graph.deleteNode(id)
        text = editor.graph.createNode('TEXT', field.id, { text: was }).id
      })
      editor.graph.updateNode(text, { text: now })
    }
    type(layer('input'), 'City', 'Town')
    type(layer('input', 1), 'Lyon', 'Paris & co')
    type(layer('textarea'), 'One', 'One\n<two>')
    type(layer('select'), 'Oat', 'Wheat')
    expect(code()).toBe(
      '<input placeholder="Town"><input value="Paris &amp; co"><textarea>One\n&lt;two&gt;</textarea><select><option>Rye<option selected>Wheat</select>'
    )
  })

  test('one radio button of a group is chosen, and one option of a list', async () => {
    const { editor, code, layer } = await setup(
      '<input type="radio" name="a" checked><input type="radio" name="a"><select><option>Rye</option><option>Oat</option></select>'
    )
    await editor.editPageField(layer('input', 1).id, { kind: 'checked', value: true })
    const { options } = expectDefined(editor.pageField(layer('select').id)).field
    expect(options.map(({ isChosen }) => isChosen)).toEqual([true, false])
    await editor.editPageField(layer('select').id, { kind: 'choose', option: options[1].id })
    await editor.editPageField(layer('select').id, { kind: 'addOption', label: 'A & B' })
    await editor.editPageField(layer('select').id, {
      kind: 'moveOption',
      option: options[0].id,
      to: 2
    })
    expect(code()).toBe(
      '<input type="radio" name="a"><input type="radio" name="a" checked><select><option selected>Oat</option><option>A &amp; B</option><option>Rye</option></select>'
    )
  })

  test('rows and columns are added, moved and taken away', async () => {
    const { editor, code, layer } = await setup(TABLE)
    const { id } = layer('Rye')
    const edit = (change: Parameters<typeof editor.editPageTable>[1]) =>
      editor.editPageTable(id, change)
    await edit({ kind: 'insertRow', at: 1, side: 'after' })
    expect(code()).toBe(body(RYE + RYE + OAT))
    editor.undoAction()
    await edit({ kind: 'moveRow', at: 1, by: 1 })
    expect(code()).toBe(body(OAT + RYE))
    await edit({ kind: 'removeRows', at: [1] })
    expect(code()).toBe(body(RYE))
    // Under the names of the columns comes a row of the table.
    await edit({ kind: 'insertRow', at: 0, side: 'after' })
    expect(code()).toBe(body(RYE + RYE))
    await edit({ kind: 'moveColumn', at: 0, by: 1 })
    expect(code()).toContain('<th>Price</th><th>Loaf</th>')
    await edit({ kind: 'removeColumns', at: [0] })
    expect(code()).toBe(
      '<table><thead><tr><th>Loaf</th></tr></thead><tbody><tr><td>Rye</td></tr><tr><td>Rye</td></tr></tbody></table>'
    )
    await edit({ kind: 'insertColumn', at: 0, side: 'after' })
    expect(code()).toContain('<th>Loaf</th><th>Loaf</th>')
    expect(editor.pageTable([id])).toMatchObject({ cells: [{ row: 2, column: 0 }] })
  })

  test('cells over several rows or columns grow and shrink with them', async () => {
    const { editor, code, layer } = await setup(
      '<table><tr><td rowspan="2">A</td><td colspan="2">B</td></tr><tr><td>C</td><td>D</td></tr></table>'
    )
    const { id } = layer('D')
    const edit = (change: Parameters<typeof editor.editPageTable>[1]) =>
      editor.editPageTable(id, change)
    await edit({ kind: 'insertRow', at: 0, side: 'after' })
    expect(code()).toBe(
      '<table><tr><td rowspan="3">A</td><td colspan="2">B</td></tr><tr><td colspan="2">B</td></tr><tr><td>C</td><td>D</td></tr></table>'
    )
    editor.undoAction()
    await edit({ kind: 'insertColumn', at: 1, side: 'after' })
    expect(code()).toBe(
      '<table><tr><td rowspan="2">A</td><td colspan="3">B</td></tr><tr><td>C</td><td>C</td><td>D</td></tr></table>'
    )
    editor.undoAction()
    await edit({ kind: 'removeRows', at: [0] })
    expect(code()).toBe('<table><tr><td>A</td><td>C</td><td>D</td></tr></table>')
  })

  test('tall cells side by side keep their order when their row goes', async () => {
    const remove = async (html: string) => {
      const { editor, code, layer } = await setup(html)
      await editor.editPageTable(layer('A').id, { kind: 'removeRows', at: [0] })
      return code()
    }
    const tall = '<td rowspan="2">A</td><td rowspan="2">B</td>'
    expect(await remove(`<table><tr>${tall}<td>C</td></tr><tr><td>D</td></tr></table>`)).toBe(
      '<table><tr><td>A</td><td>B</td><td>D</td></tr></table>'
    )
    expect(await remove(`<table><tr><td>C</td>${tall}</tr><tr><td>D</td></tr></table>`)).toBe(
      '<table><tr><td>D</td><td>A</td><td>B</td></tr></table>'
    )
  })

  test('a row under a cell that ends has one in its place, beside a cell that goes on', async () => {
    const { editor, code, layer } = await setup(
      '<table><tr><td rowspan="2">A</td><td>B</td><td>C</td></tr><tr><td rowspan="2">D</td><td>E</td></tr><tr><td>F</td><td>G</td></tr></table>'
    )
    await editor.editPageTable(layer('E').id, { kind: 'insertRow', at: 1, side: 'after' })
    expect(code()).toBe(
      '<table><tr><td rowspan="2">A</td><td>B</td><td>C</td></tr><tr><td rowspan="3">D</td><td>E</td></tr><tr><td>A</td><td>E</td></tr><tr><td>F</td><td>G</td></tr></table>'
    )
  })

  test('deleting cells empties them, and takes a whole row away', async () => {
    const { editor, code, layer } = await setup(TABLE)
    const cell = (text: string) => expectDefined(layer(text).parentId)
    editor.select([cell('4')])
    editor.deleteSelected()
    await Bun.sleep(50)
    expect(code()).toBe(body(RYE.replace('4', '') + OAT))
    editor.undoAction()
    editor.select([cell('Rye'), cell('4')])
    editor.deleteSelected()
    await Bun.sleep(50)
    expect(code()).toBe(body(OAT))
  })

  test('a cell gives its column and its row their size', async () => {
    const { editor, code, layer } = await setup(TABLE)
    const cell = expectDefined(layer('4').parentId)
    const element = expectDefined(editor.graph.getNode(cell)?.writtenElement)
    await editor.editPageTable(cell, { kind: 'cellSize', cell: element, width: 90, height: 60 })
    expect(code()).toContain('<th style="box-sizing: border-box; width: 90px;">Price</th>')
    expect(code()).toContain('<td style="box-sizing: border-box; height: 60px;">4</td>')
    await editor.editPageTable(cell, { kind: 'alignColumn', at: 1, align: 'right' })
    expect(code()?.match(/text-align: right/g)).toHaveLength(3)
  })

  test('duplicating cells copies their row, or the columns selected whole', async () => {
    const { editor, code, layer } = await setup(TABLE)
    const cell = (text: string) => expectDefined(layer(text).parentId)
    editor.select([cell('Rye')])
    editor.duplicateSelected()
    await Bun.sleep(50)
    expect(code()).toBe(body(RYE + RYE + OAT))
    editor.undoAction()
    editor.select(['Loaf', 'Rye', 'Oat'].map(cell))
    editor.duplicateSelected()
    await Bun.sleep(50)
    expect(code()).toContain('<th>Loaf</th><th>Loaf</th><th>Price</th>')
  })

  test('a table and a field only hold their own layers', async () => {
    const { editor, layer } = await setup(`<section>${TABLE}<input></section>`)
    const cell = expectDefined(layer('Rye').parentId)
    const table = layer('table').id
    expect(editor.acceptsChildren(cell)).toBe(true)
    expect(editor.acceptsChildren(table)).toBe(false)
    expect(editor.acceptsChildren(layer('input').id)).toBe(false)
    expect(editor.acceptingParent(layer('input').id)).toBe(layer('section').id)
    expect(editor.movingLayer(cell)).toBe(table)
    expect(editor.movingLayer(table)).toBe(table)
  })

  test('an empty field gets a word to type over', async () => {
    const { editor, code, layer } = await setup('<input><h1>Bread</h1>')
    const { id } = layer('input')
    expect(editor.isEmptyPageElement(id)).toBe(true)
    await editor.fillEmptyPageElement(id)
    expect(code()).toBe('<input value="Text"><h1>Bread</h1>')
    expect(editor.isEmptyPageElement(layer('Bread').id)).toBe(false)
  })
})
