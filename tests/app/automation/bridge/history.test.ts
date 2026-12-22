import { describe, expect, test } from 'bun:test'

import { OpenDocument, standInBrowser } from '#tests/helpers/automation'

standInBrowser()

const undo = async (doc: OpenDocument) => (await doc.ask('undo')).result
const redo = async (doc: OpenDocument) => (await doc.ask('redo')).result
const applied = (label: string) => ({ applied: true, label: `Agent: ${label}` })

/** A document whose other page holds a frame. */
function withOtherPage() {
  const doc = new OpenDocument()
  const other = doc.graph.addPage('Other').id
  const size = { width: 200, height: 200 }
  return { doc, other, card: doc.draw('FRAME', { inside: other, name: 'Card', ...size }) }
}

describe('undo and redo', () => {
  test('step through what a tool changed, by name', async () => {
    const doc = new OpenDocument()
    const box = doc.draw('RECTANGLE')
    await doc.tool('set_opacity', { id: box, value: 0.5 })
    expect(await undo(doc)).toEqual(applied('set_opacity'))
    expect(doc.layer(box).opacity).toBe(1)
    expect(await redo(doc)).toEqual(applied('set_opacity'))
    expect(doc.layer(box).opacity).toBe(0.5)
  })

  test('leave what the person did to them', async () => {
    const doc = new OpenDocument()
    const { store } = doc
    const box = doc.draw('RECTANGLE')
    store.updateNodeWithUndo(box, { opacity: 0.5 }, 'Set opacity')
    expect(await undo(doc).catch(String)).toContain(
      'The last change ("Set opacity") was made in the editor'
    )
    expect(doc.layer(box).opacity).toBe(0.5)

    store.undoAction()
    expect(await redo(doc).catch(String)).toContain(
      'The last undone change ("Set opacity") was made in the editor'
    )
    expect(doc.layer(box).opacity).toBe(1)
  })

  test('have nothing to do after a script that only reads', async () => {
    const doc = new OpenDocument()
    await doc.ask('eval', { code: 'return figma.currentPage.name' })
    expect(doc.store.undo.canUndo).toBe(false)
    expect(await redo(doc)).toEqual({ applied: false, label: null })
  })
})

describe('undo takes back', () => {
  test('a layer that a tool made', async () => {
    const doc = new OpenDocument()
    const box = { type: 'RECTANGLE', x: 0, y: 0, width: 40, height: 40, name: 'Card' }
    await doc.tool('create_shape', box)
    expect(doc.names()).toEqual(['Card'])
    expect(await undo(doc)).toEqual(applied('create_shape'))
    expect(doc.names()).toEqual([])
  })

  test('a deletion, without a touch to the other layers', async () => {
    const doc = new OpenDocument()
    const kept = doc.draw('RECTANGLE', { name: 'Kept' })
    const deleted = doc.draw('RECTANGLE', { name: 'Deleted', x: 60 })
    const untouched = doc.graph.getNode(kept)
    await doc.tool('delete_node', { id: deleted })

    await undo(doc)
    expect(doc.names()).toEqual(['Kept', 'Deleted'])
    expect(doc.layer(deleted).x).toBe(60)
    expect(doc.graph.getNode(kept)).toBe(untouched)

    await redo(doc)
    expect(doc.names()).toEqual(['Kept'])
    expect(doc.graph.getNode(kept)).toBe(untouched)
  })

  test('a whole script at once', async () => {
    const doc = new OpenDocument()
    const { createdNodeIds } = await doc.tool<{ createdNodeIds: string[] }>('use_figma', {
      code: `
        const [card, title] = [figma.createFrame(), figma.createText()]
        card.layoutMode = 'VERTICAL'
        title.characters = 'Title'
        card.appendChild(title)
        return { createdNodeIds: [card.id, title.id] }`
    })
    const made = () => createdNodeIds.map((id) => doc.graph.getNode(id)?.type)
    expect(made()).toEqual(['FRAME', 'TEXT'])
    expect(await undo(doc)).toEqual(applied('use_figma'))
    expect(made()).toEqual([undefined, undefined])
  })

  test('what a script did before it failed', async () => {
    const doc = new OpenDocument()
    const code = "figma.createFrame().name = 'Partial'; figma.showUI('<p>')"
    expect(await doc.tool('use_figma', { code }).catch(String)).toContain(
      'figma.showUI is not supported in Kalka'
    )
    expect(doc.names()).toEqual(['Partial'])
    await undo(doc)
    expect(doc.names()).toEqual([])
  })

  test('what a script did to other pages and variables', async () => {
    const { doc, other, card } = withOtherPage()
    const state = () => ({
      pages: doc.graph.getPages().map(({ name }) => name),
      card: doc.layer(card).name,
      variables: [...doc.graph.variables.values()].map(({ name }) => name),
      collections: doc.graph.variableCollections.size
    })
    const before = state()
    const ids = doc.graph.getPages().map(({ id }) => id)
    expect(ids).toContain(other)

    await doc.ask('eval', {
      code: `
        const other = figma.root.children.find(({ name }) => name === 'Other')
        other.findOne(({ name }) => name === 'Card').name = 'Renamed'
        other.name = 'Renamed page'
        figma.createPage().name = 'Added'
        const colors = figma.createVariableCollection('Colors')
        figma.createVariable('Brand', 'COLOR', colors.id)`
    })
    const after = {
      pages: [before.pages[0], 'Renamed page', 'Added'],
      card: 'Renamed',
      variables: ['Brand'],
      collections: 1
    }
    expect(state()).toEqual(after)
    expect(await undo(doc)).toEqual(applied('eval'))
    expect(state()).toEqual(before)
    expect(doc.graph.getPages().map(({ id }) => id)).toEqual(ids)
    await redo(doc)
    expect(state()).toEqual(after)
  })

  test('a render into a frame of another page', async () => {
    const { doc, card } = withOtherPage()
    await doc.tool('render', { jsx: '<Frame name="Rendered" w={40} h={40} />', parent_id: card })
    expect(doc.names(card)).toEqual(['Rendered'])
    await undo(doc)
    expect(doc.names(card)).toEqual([])
  })

  test('a render that took the place of a layer of another page', async () => {
    const { doc, card } = withOtherPage()
    const placeholder = doc.draw('RECTANGLE', { name: 'Placeholder', inside: card })
    // The replaced layer decides where the render goes, not the parent.
    const place = { replace_id: placeholder, parent_id: doc.page }
    await doc.tool('render', { jsx: '<Frame name="Rendered" w={40} h={40} />', ...place })
    expect(doc.names(card)).toEqual(['Rendered'])
    await undo(doc)
    expect(doc.layer(card).childIds).toEqual([placeholder])
  })
})
