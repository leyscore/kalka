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

  test('the component is there whichever page is read first', async () => {
    const { editor, graph, chip, slot } = setup()
    editor.reparentNodes([chip.id], slot)
    const opened = await parseFigFile(await save(graph), { populate: 'none' })
    for (const { id } of opened.getPages().toReversed()) populateFigPage(opened, id)
    expect(pagesOf(opened)).toEqual(pagesOf(graph))
  })
})
