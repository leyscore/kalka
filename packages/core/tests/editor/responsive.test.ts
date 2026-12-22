import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { counterpartIn, createBreakpoint, responsiveOverrides } from '@kalka/scene-graph'

const settle = () =>
  new Promise<void>((resolve) => {
    queueMicrotask(resolve)
  })

function setup() {
  const editor = createEditor()
  const pageId = editor.state.currentPageId
  const desktop = editor.graph.createNode('FRAME', pageId, {
    name: 'Desktop',
    width: 1440,
    height: 900,
    layoutMode: 'VERTICAL'
  })
  const title = editor.graph.createNode('TEXT', desktop.id, {
    name: 'Title',
    text: 'Hi',
    fontSize: 76
  })
  const tablet = createBreakpoint(editor.graph, desktop.id, 810, 'Tablet')
  const phone = createBreakpoint(editor.graph, desktop.id, 390, 'Phone')
  if (!tablet || !phone) throw new Error('No breakpoints')
  const copy = (id: string, artboard: typeof phone) => {
    const node = editor.graph.getNode(id)
    const found = node && counterpartIn(editor.graph, node, artboard)
    if (!found) throw new Error('No copy')
    return found
  }
  return { editor, desktop, title, tablet, phone, copy }
}

describe('breakpoint sync in the editor', () => {
  test('an edit reaches every narrower breakpoint, and undo takes it back from all', () => {
    const { editor, title, tablet, phone, copy } = setup()
    editor.updateNodeWithUndo(copy(title.id, phone).id, { fontSize: 40 }, 'phone size')
    editor.updateNodeWithUndo(title.id, { fontSize: 88, text: 'Hello' }, 'desktop')
    expect(copy(title.id, tablet).fontSize).toBe(88)
    expect(copy(title.id, phone).fontSize).toBe(40)
    expect(copy(title.id, phone).text).toBe('Hello')

    editor.undoAction()
    expect(copy(title.id, tablet).fontSize).toBe(76)
    expect(copy(title.id, phone).text).toBe('Hi')
    expect(responsiveOverrides(editor.graph, copy(title.id, phone))).toEqual(['fontSize'])
  })

  test('layers added in the primary appear in each breakpoint; deleting a copy deletes it everywhere', async () => {
    const { editor, desktop, tablet, phone } = setup()
    const badge = editor.graph.createNode('FRAME', desktop.id, { name: 'Badge' })
    await settle()
    expect(editor.graph.getChildren(tablet.id).map((node) => node.name)).toEqual(['Title', 'Badge'])

    const phoneBadge = editor.graph.getChildren(phone.id).find((node) => node.name === 'Badge')
    if (!phoneBadge) throw new Error('No copy')
    editor.graph.deleteNode(phoneBadge.id)
    await settle()
    expect(editor.graph.getNode(badge.id)).toBeUndefined()
    expect(editor.graph.getChildren(tablet.id).map((node) => node.name)).toEqual(['Title'])
  })

  test('deleting a breakpoint removes it alone, and undo brings it back', async () => {
    const { editor, desktop, title, tablet, phone } = setup()
    await settle()
    const names = (id: string) => editor.graph.getChildren(id).map((node) => node.name)
    editor.select([tablet.id])
    editor.deleteSelected()
    await settle()
    expect(editor.graph.getNode(tablet.id)).toBeUndefined()
    expect(editor.graph.getNode(desktop.id)).toBeDefined()
    expect(editor.graph.getNode(phone.id)?.responsiveSource).toBe(desktop.id)
    // The layers of the other artboards are not the deleted breakpoint's.
    expect(editor.graph.getNode(title.id)).toBeDefined()
    expect(names(desktop.id)).toEqual(['Title'])
    expect(names(phone.id)).toEqual(['Title'])

    editor.undoAction()
    await settle()
    expect(editor.graph.getNode(tablet.id)?.responsiveSource).toBe(desktop.id)
    expect(names(tablet.id)).toEqual(['Title'])
    expect(names(desktop.id)).toEqual(['Title'])
    expect(names(phone.id)).toEqual(['Title'])
  })

  test('deleting a group copy in a breakpoint deletes the group everywhere, once', async () => {
    const { editor, desktop, tablet, phone } = setup()
    const group = editor.graph.createNode('FRAME', desktop.id, { name: 'Group' })
    editor.graph.createNode('RECTANGLE', group.id, { name: 'Inner' })
    await settle()
    const tabletGroup = editor.graph.getChildren(tablet.id).find((node) => node.name === 'Group')
    if (!tabletGroup) throw new Error('No copy')
    editor.select([tabletGroup.id])
    editor.deleteSelected()
    await settle()
    const names = (id: string) => editor.graph.getChildren(id).map((node) => node.name)
    expect(editor.graph.getNode(group.id)).toBeUndefined()
    expect(names(desktop.id)).toEqual(['Title'])
    expect(names(tablet.id)).toEqual(['Title'])
    expect(names(phone.id)).toEqual(['Title'])

    editor.undoAction()
    await settle()
    expect(names(desktop.id)).toEqual(['Title', 'Group'])
    expect(editor.graph.getChildren(group.id).map((node) => node.name)).toEqual(['Inner'])
    expect(names(tablet.id)).toEqual(['Title', 'Group'])
    expect(names(phone.id)).toEqual(['Title', 'Group'])
  })
})
