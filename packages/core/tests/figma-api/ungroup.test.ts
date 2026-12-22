import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

function outline(graph: SceneGraph, id: string): string {
  const { name, childIds } = graph.getNode(id) ?? { name: '', childIds: [] }
  const inside = childIds.map((child) => outline(graph, child)).join(' ')
  return inside ? `${name}(${inside})` : name
}

const pages = (graph: SceneGraph) => graph.getPages().map(({ id }) => outline(graph, id))

async function reopened(graph: SceneGraph): Promise<string[]> {
  const file = await exportFigFile(graph)
  return pages(await parseFigFile(file.slice().buffer, { populate: 'all' }))
}

/** A card component with a group and a button in it, and an instance of the card. */
function setup() {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', pageId, { name: 'Button' })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', pageId, { name: 'Card' })
  const group = graph.createNode('GROUP', card.id, { name: 'Group' })
  graph.createNode('RECTANGLE', group.id, { name: 'Photo' })
  graph.createInstance(button.id, card.id)
  const shown = graph.createInstance(card.id, pageId, { name: 'Shown' })
  if (!shown) throw new Error('No instance')
  const [shownGroup, shownButton] = graph.getChildren(shown.id)
  const figma = new FigmaAPI(graph)
  const node = (id: string) => {
    const found = figma.getNodeById(id)
    if (!found) throw new Error(`No ${id}`)
    return found
  }
  return { graph, pageId, button, card, shown, shownGroup, shownButton, figma, node }
}

describe('the layers an instance has from its component', () => {
  test('can’t be ungrouped or moved out, and the file still saves', async () => {
    const { graph, shown, shownGroup, shownButton, figma, node } = setup()
    expect(() => figma.ungroup(node(shownGroup.id))).toThrow('in ungroup')
    expect(() => {
      figma.currentPage.appendChild(node(shownButton.id))
    }).toThrow('Node is inside of an instance')
    expect(outline(graph, shown.id)).toBe('Shown(Group(Photo) Button(Label))')
    expect(await reopened(graph)).toEqual(pages(graph))
  })

  test('give copies that follow the component they show', async () => {
    const { graph, pageId, button, shownButton } = setup()
    const copy = graph.cloneTree(shownButton.id, pageId, { name: 'Copy' })
    expect(copy?.componentId).toBe(button.id)
    graph.createNode('RECTANGLE', button.id, { name: 'Icon' })
    await settle()
    expect(outline(graph, copy?.id ?? '')).toBe('Copy(Label Icon)')
    expect(await reopened(graph)).toEqual(pages(graph))
  })
})

test('an instance keeps what was hidden in it once its component is ungrouped', async () => {
  const { graph, pageId, card, shownButton, figma, node } = setup()
  graph.createInstance(card.id, pageId, { name: 'Other' })
  figma.ungroup(node(card.id))
  await settle()
  node(shownButton.childIds[0]).visible = false
  await settle()

  const file = await exportFigFile(graph)
  const read = await parseFigFile(file.slice().buffer, { populate: 'all' })
  const shown = Array.from(read.getAllNodes()).find(({ name }) => name === 'Shown')
  const button = read.getNode(shown?.childIds[1] ?? '')
  expect(read.getNode(button?.childIds[0] ?? '')?.visible).toBe(false)
})

test('ungrouping a layer that holds nothing leaves it', () => {
  const { graph, pageId, figma, node } = setup()
  const text = graph.createNode('TEXT', pageId, { name: 'Title' })
  expect(() => figma.ungroup(node(text.id))).toThrow('in ungroup')
  expect(graph.getNode(text.id)).toBeDefined()
})
