import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core'
import { createEditor } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'

/** Component sync runs after the edit, in a microtask. */
const synced = () => Promise.resolve()

/** A Card with a slot, and an instance of it. */
function cards() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 300 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 100, height: 100 })
  graph.createNode('RECTANGLE', body.id, { name: 'Default', width: 10, height: 10 })
  editor.convertToSlot(body.id)
  const instance = graph.createInstance(card.id, page, { x: 400 })
  if (!instance) throw new Error('No instance')
  const copy = async (...ids: string[]) => {
    editor.select(ids)
    const { snapshot } = await editor.prepareCopy()
    if (!snapshot) throw new Error('Nothing copied')
    return snapshot
  }
  return { editor, graph, page, card, body, instance, copy }
}

/** The names in a tree, as `Parent[Child Child]`. */
function names(graph: SceneGraph, id: string): string {
  const inside = graph.getChildren(id).map((child) => names(graph, child.id))
  const name = graph.getNode(id)?.name ?? ''
  return inside.length > 0 ? `${name}[${inside.join(' ')}]` : name
}

const reopen = async (graph: SceneGraph) =>
  parseFigFile((await exportFigFile(graph)).slice().buffer)

test('a component pasted into itself has a slot apart from the original’s', async () => {
  const { editor, graph, card, instance, copy } = cards()
  const snapshot = await copy(card.id)
  editor.select([card.id])
  await editor.pasteSnapshot(snapshot)
  await synced()

  const [, inner] = graph.getChildren(instance.id)
  const [slot] = graph.getChildren(inner.id)
  editor.createShape('ELLIPSE', 0, 0, 10, 10, slot.id, 'Mine')
  const shown = 'Card[Body[Default] Card[Body[Default Mine]]]'
  expect(names(graph, instance.id)).toBe(shown)
  expect(names(await reopen(graph), instance.id)).toBe(shown)
})

test('an instance copied with its component keeps what it has in the slot', async () => {
  const { editor, graph, card, instance, copy } = cards()
  const [slot] = graph.getChildren(instance.id)
  editor.createShape('ELLIPSE', 0, 0, 10, 10, slot.id, 'Mine')
  const snapshot = await copy(card.id, instance.id)
  editor.select([])
  await editor.pasteSnapshot(snapshot)
  await synced()

  const [copied, used] = [...editor.state.selectedIds]
  const [definition] = graph.getNode(copied)?.componentPropertyDefinitions ?? []
  expect(definition.id).not.toBe(card.componentPropertyDefinitions[0].id)
  expect(Object.keys(graph.getNode(used)?.componentPropertyAssignments ?? {})).toEqual([
    definition.id
  ])
  expect(names(graph, used)).toBe('Card[Body[Default Mine]]')
  expect(names(await reopen(graph), used)).toBe('Card[Body[Default Mine]]')
})

test('a slot is not taken along by a component drawn around it', async () => {
  const { editor, graph, card, body, copy } = cards()
  editor.select([body.id])
  editor.groupSelected()
  editor.createComponentFromSelection()
  const [around] = [...editor.state.selectedIds]
  const snapshot = await copy(around)
  editor.select([card.id])
  await editor.pasteSnapshot(snapshot)
  const slots = [...graph.getAllNodes()].filter(
    ({ parentId, componentPropertyReferences }) =>
      graph.closest(parentId ?? '', ({ id }) => id === card.id) &&
      componentPropertyReferences.length > 0
  )
  expect(slots.map(({ id }) => id)).toEqual([body.id])
})

test('a slot made into a component stays a slot, in the new component', async () => {
  const { editor, graph, card, body, instance } = cards()
  editor.select([body.id])
  editor.createComponentFromSelection()
  await synced()

  const [made] = graph.getChildren(card.id)
  expect([made.type, graph.getNode(body.id)?.type]).toEqual(['COMPONENT', 'FRAME'])
  const [shown] = graph.getChildren(instance.id)
  const [slot] = graph.getChildren(shown.id)
  editor.createShape('ELLIPSE', 0, 0, 10, 10, slot.id, 'Mine')
  const filled = 'Card[Body[Body[Default Mine]]]'
  expect(names(graph, instance.id)).toBe(filled)
  expect(names(await reopen(graph), instance.id)).toBe(filled)
})
