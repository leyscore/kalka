import { describe, expect, test } from 'bun:test'

import { liveEditor } from '#vue-tests/helpers/live-editor'

import { OpenLayers } from '#vue/primitives/LayerTree/open'
import { useLayerRows } from '#vue/primitives/LayerTree/useLayerRows'
import { useLayerSelection } from '#vue/primitives/LayerTree/useLayerSelection'

/** A page with two frames: Card, holding Title in Header, and Footer. */
function setup() {
  const { editor, graph, page, inside } = liveEditor()
  const card = graph.createNode('FRAME', page.id, { name: 'Card' })
  const header = graph.createNode('FRAME', card.id, { name: 'Header' })
  const title = graph.createNode('TEXT', header.id, { name: 'Title' })
  const footer = graph.createNode('FRAME', page.id, { name: 'Footer' })
  const rows = inside(() => useLayerRows(editor))
  const selection = inside(() =>
    useLayerSelection(editor, { rows: () => rows.visibleRows.value, reveal: rows.reveal })
  )
  const names = () => rows.visibleRows.value.map((row) => row.node.name)
  return { editor, rows, selection, names, card, header, title, footer }
}

const click = { additive: false, range: false }

describe('the rows of the layer tree', () => {
  test('open around a layer selected on the canvas, and fold on Collapse layers', () => {
    const { editor, names, title } = setup()
    expect(names()).toEqual(['Footer', 'Card'])
    editor.select([title.id])
    expect(names()).toEqual(['Footer', 'Card', 'Header', 'Title'])
    editor.collapseLayers()
    expect(names()).toEqual(['Footer', 'Card'])
  })

  test('show a rename at once, and a new layer once the edit is over', async () => {
    const { editor, rows, names, card, footer } = setup()
    editor.updateNode(card.id, { name: 'Hero' })
    expect(names()).toEqual(['Footer', 'Hero'])
    const version = rows.treeVersion.value
    editor.graph.createNode('TEXT', footer.id, { name: 'Legal' })
    editor.graph.createNode('TEXT', footer.id, { name: 'Links' })
    rows.toggle(footer.id)
    await Promise.resolve()
    expect(rows.treeVersion.value).toBe(version + 1)
    expect(names()).toEqual(['Footer', 'Links', 'Legal', 'Hero'])
    rows.toggle(footer.id)
    expect(names()).toEqual(['Footer', 'Hero'])
  })

  test('open and close with the keyboard, which hands over a plain list', () => {
    const { rows, names, card, header } = setup()
    rows.expanded.value = [card.id, card.id]
    expect(names()).toEqual(['Footer', 'Card', 'Header'])
    expect([...rows.expanded.value]).toEqual([card.id])
    rows.toggle(header.id)
    expect(names()).toEqual(['Footer', 'Card', 'Header', 'Title'])
    rows.expanded.value = rows.expanded.value.filter((id) => id !== card.id)
    expect(names()).toEqual(['Footer', 'Card'])
    expect(rows.expanded.value.includes(header.id)).toBe(true)
  })

  test('list the open layers as an array does, whatever is made from it', () => {
    const open = new OpenLayers(['a', 'b', 'a'])
    expect([...open]).toEqual(['a', 'b'])
    expect([open.includes('b'), open.includes('c')]).toEqual([true, false])
    const rest = open.filter((id) => id !== 'a')
    expect(rest).not.toBeInstanceOf(OpenLayers)
    expect([rest.includes('a'), rest.includes('b')]).toEqual([false, true])
  })

  test('select a range from the last row clicked, and one more layer with the editor', () => {
    const { editor, selection, card, footer } = setup()
    const selected = () => [...editor.state.selectedIds]
    selection.select(footer.id, click)
    selection.select(card.id, { additive: false, range: true })
    expect(selected()).toEqual([footer.id, card.id])
    selection.select(card.id, click)
    selection.select(footer.id, { additive: true, range: false })
    expect(selected()).toEqual([card.id, footer.id])
  })

  test('enter the container around the layer clicked', () => {
    const { editor, selection, header, title, card } = setup()
    selection.select(title.id, click)
    expect(editor.state.enteredContainerId).toBe(header.id)
    selection.select(card.id, click)
    expect(editor.state.enteredContainerId).toBeNull()
  })
})
