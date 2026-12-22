import { describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core'
import { createEditor } from '@kalka/core/editor'
import { populateFigPage } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

/** A page's layers as `type name -> main component (children)`. */
function outline(graph: SceneGraph, id: string): string {
  const node = graph.getNode(id)
  if (!node) return 'missing'
  const main = node.componentId ? graph.getNode(node.componentId)?.name : undefined
  const children = node.childIds.map((child) => outline(graph, child))
  return [
    `${node.type} ${node.name}`,
    ...(node.type === 'INSTANCE' ? [`-> ${main}`] : []),
    ...(children.length > 0 ? [`(${children.join(', ')})`] : [])
  ].join(' ')
}

const pagesOf = (graph: SceneGraph) => graph.getPages().map(({ id }) => outline(graph, id))

/** A card whose instance holds a component, Chip, in its slot; both pages show Chip. */
function setup() {
  const editor = createEditor()
  const { graph } = editor
  const [page] = graph.getPages()
  const card = graph.createNode('COMPONENT', page.id, { name: 'Card', width: 200, height: 200 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 100, height: 100 })
  graph.createNode('TEXT', body.id, { name: 'Label', text: 'Hello' })
  editor.select([body.id])
  editor.createSlot()
  const filled = graph.createInstance(card.id, page.id)
  const chip = graph.createNode('COMPONENT', page.id, { name: 'Chip', width: 20, height: 20 })
  graph.createNode('RECTANGLE', chip.id, { name: 'Dot', width: 8, height: 8 })
  graph.createInstance(chip.id, page.id, { name: 'Chip here' })
  const second = graph.addPage('Second')
  graph.createInstance(chip.id, second.id, { name: 'Chip there' })
  const slot = filled?.childIds[0]
  if (!slot) throw new Error('No slot')
  return { editor, graph, chip, slot }
}

/** A card whose Body slot is in a component drawn inside the card, and an instance of the card. */
function slotInNestedComponent() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 200 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 100, height: 100 })
  graph.createNode('TEXT', body.id, { name: 'Label', text: 'Hello' })
  editor.select([body.id])
  editor.createSlot()
  editor.groupSelected()
  editor.createComponentFromSelection()
  const placed = graph.createInstance(card.id, page)
  const [inner] = graph.getChildren(placed?.id ?? '')
  const [slot] = graph.getChildren(inner.id)
  return { editor, graph, inner, slot }
}

const save = async (graph: SceneGraph) => (await exportFigFile(graph)).slice().buffer

describe('a component in the slot of an instance', () => {
  test('a document with a component dragged into a slot opens again as it was', async () => {
    const { editor, graph, chip, slot } = setup()
    editor.reparentNodes([chip.id], slot)
    const before = pagesOf(graph)
    expect(before[0]).toContain('(FRAME Body (TEXT Label, COMPONENT Chip (RECTANGLE Dot)))')

    const opened = await parseFigFile(await save(graph))
    expect(pagesOf(opened)).toEqual(before)
    expect(pagesOf(await parseFigFile(await save(opened)))).toEqual(before)
  })

  test('so does one with a component made from a layer in a slot', async () => {
    const { editor, graph, slot } = setup()
    editor.select([...(graph.getNode(slot)?.childIds ?? [])])
    editor.createMultipleComponents()
    const before = pagesOf(graph)
    expect(before[0]).toContain('(FRAME Body (COMPONENT Label (TEXT Label)))')
    expect(pagesOf(await parseFigFile(await save(graph)))).toEqual(before)
  })

  test('so does one with a component inside such a component', async () => {
    const { editor, graph, chip, slot } = setup()
    editor.select([...(graph.getNode(slot)?.childIds ?? [])])
    editor.createComponentFromSelection()
    editor.reparentNodes([chip.id], graph.getNode(slot)?.childIds[0] ?? '')
    const before = pagesOf(graph)
    expect(before[0]).toContain('COMPONENT Label (TEXT Label, COMPONENT Chip (RECTANGLE Dot))')
    const saved = await save(graph)
    expect(pagesOf(await parseFigFile(saved))).toEqual(before)

    const opened = await parseFigFile(saved, { populate: 'none' })
    for (const { id } of opened.getPages().toReversed()) populateFigPage(opened, id)
    expect(pagesOf(opened)).toEqual(before)
  })

  test('the component is there whichever page is read first', async () => {
    const { editor, graph, chip, slot } = setup()
    editor.reparentNodes([chip.id], slot)
    const opened = await parseFigFile(await save(graph), { populate: 'none' })
    for (const { id } of opened.getPages().toReversed()) populateFigPage(opened, id)
    expect(pagesOf(opened)).toEqual(pagesOf(graph))
  })
})

test('a slot inside the slot of an instance is written once, with what it holds', async () => {
  const editor = createEditor()
  const { graph } = editor
  const [page] = graph.getPages()
  const card = graph.createNode('COMPONENT', page.id, { name: 'Card', width: 200, height: 200 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 100, height: 100 })
  const media = graph.createNode('FRAME', body.id, { name: 'Media', width: 80, height: 80 })
  for (const { id } of [body, media]) {
    editor.select([id])
    editor.createSlot()
  }
  const filled = graph.createInstance(card.id, page.id)
  graph.createInstance(card.id, page.id, { name: 'Empty' })
  const slot = graph.getNode(filled?.childIds[0] ?? '')
  editor.createShape('RECTANGLE', 0, 0, 10, 10, slot?.childIds[0])
  editor.createShape('ELLIPSE', 0, 0, 10, 10, slot?.id)
  const before = pagesOf(graph)
  expect(before[0]).toContain(
    '(FRAME Body (FRAME Media (RECTANGLE Rectangle 1), ELLIPSE Ellipse 1))'
  )

  const opened = await parseFigFile(await save(graph))
  expect(pagesOf(opened)).toEqual(before)
  expect(pagesOf(await parseFigFile(await save(opened)))).toEqual(before)
})

test('what an instance puts in the slot of a component inside its component reopens', async () => {
  const { editor, graph, slot } = slotInNestedComponent()
  editor.createShape('ELLIPSE', 0, 0, 10, 10, slot.id, 'Added')
  const reopened = await parseFigFile(await save(graph))
  expect(pagesOf(reopened)).toEqual(pagesOf(graph))
  expect(pagesOf(reopened)[0]).toContain('ELLIPSE Added')
})

test('no slot is made in what an instance shows of a component inside its component', () => {
  const { editor, graph, inner } = slotInNestedComponent()
  const plain = graph.createNode('FRAME', inner.id, { name: 'Plain' })
  expect(inner.type).toBe('COMPONENT')
  expect(editor.convertToSlot(plain.id)).toBeNull()
  expect(inner.componentPropertyDefinitions).toEqual([])
})

/** An instance of Outer, whose component Inner has a slot of its own, on the page or in a card. */
function slotOfInnerComponent() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const outer = graph.createNode('COMPONENT', page, { name: 'Outer', width: 200, height: 200 })
  const inner = graph.createNode('COMPONENT', outer.id, { name: 'Inner', width: 100, height: 100 })
  const body = graph.createNode('FRAME', inner.id, { name: 'Body', width: 50, height: 50 })
  editor.select([body.id])
  editor.createSlot()
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 300 })
  const [alone, inCard] = [page, card.id].map((parent) => graph.createInstance(outer.id, parent))
  graph.createInstance(card.id, page)
  const fill = (id = '', name = '') => {
    const [copy] = graph.getChildren(id)
    editor.createShape('ELLIPSE', 0, 0, 10, 10, copy.childIds[0], name)
  }
  return { editor, graph, page, outer, card, alone, inCard, fill }
}

test('what an instance puts in the slot an inner component has itself reopens', async () => {
  const { graph, card, alone, inCard, fill } = slotOfInnerComponent()
  fill(alone?.id, 'On the page')
  fill(inCard?.id, 'In the card')
  graph.syncInstances(card.id)
  const [before] = pagesOf(graph)
  expect(before.match(/ELLIPSE On the page/g)).toHaveLength(1)
  expect(before.match(/ELLIPSE In the card/g)).toHaveLength(2)

  const reopened = await parseFigFile(await save(graph))
  expect(pagesOf(reopened)[0]).toBe(before)
  expect(pagesOf(await parseFigFile(await save(reopened)))[0]).toBe(before)
})
