import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile, populateAllFigPages } from '@kalka/core/io/formats/fig'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import { registerReaderRecovery } from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

type Editor = ReturnType<typeof createEditor>

/** Lets the instances follow the edits to their components. */
const synced = () => Bun.sleep(0)

function layerIn(graph: SceneGraph, root: string, name: string): SceneNode {
  const pending = graph.getChildren(root)
  for (let layer = pending.pop(); layer; layer = pending.pop()) {
    if (layer.name === name) return layer
    pending.push(...graph.getChildren(layer.id))
  }
  throw new Error(`No layer ${name}`)
}

/**
 * A Button on the first page, a Card that holds one on the page asked for, and on the second page
 * a card with another label on its button.
 */
async function savedCards(cardPage: 'first' | 'second'): Promise<ArrayBuffer> {
  const { graph, updateNodeWithUndo } = createEditor()
  const [first] = graph.getPages()
  const second = graph.addPage('Second')
  const button = graph.createNode('COMPONENT', first.id, { name: 'Button' })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  graph.createNode('RECTANGLE', button.id, { name: 'Icon' })
  const page = cardPage === 'first' ? first : second
  const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
  graph.createInstance(button.id, card.id)
  const shown = graph.createInstance(card.id, second.id, { name: 'Shown' })
  if (!shown) throw new Error('No instance')
  await synced()
  updateNodeWithUndo(layerIn(graph, shown.id, 'Label').id, { text: 'Sell' }, 'Edit text')
  await synced()
  return new Uint8Array(await exportFigFile(graph)).buffer
}

function secondPage(graph: SceneGraph): string[] {
  const line = (id: string): string => {
    const node = graph.getNode(id)
    const text = node?.type === 'TEXT' ? `=${node.text}` : ''
    return `${node?.name}${text}(${(node?.childIds ?? []).map(line).join(', ')})`
  }
  return graph.getPages()[1].childIds.map(line)
}

const edits: Record<string, (editor: Editor, button: string) => void> = {
  'the deletion of the layer an instance changes': (editor, button) => {
    editor.select([layerIn(editor.graph, button, 'Label').id])
    editor.deleteSelected()
  },
  'the deletion of another layer': (editor, button) => {
    editor.select([layerIn(editor.graph, button, 'Icon').id])
    editor.deleteSelected()
  },
  'a new frame around the layer an instance changes': (editor, button) => {
    editor.select([layerIn(editor.graph, button, 'Label').id])
    editor.wrapInAutoLayout()
  },
  'a new layer': ({ graph }, button) => {
    graph.createNode('ELLIPSE', button, { name: 'Badge' })
  }
}

async function editButton(graph: SceneGraph, edit: (typeof edits)[string]): Promise<void> {
  const editor = createEditor({ graph })
  const [button] = graph.getChildren(graph.getPages()[0].id)
  edit(editor, button.id)
  await synced()
}

describe('a component edited before the other pages of its file are loaded', () => {
  for (const cardPage of ['first', 'second'] as const) {
    for (const [name, edit] of Object.entries(edits)) {
      test(`shows ${name} on them, with Card on the ${cardPage} page`, async () => {
        const bytes = await savedCards(cardPage)
        const whole = await parseFigFile(bytes.slice(0), { populate: 'all' })
        await editButton(whole, edit)
        const expected = secondPage(whole)

        const graph = await parseFigFile(bytes.slice(0), { populate: 'first-page' })
        await editButton(graph, edit)
        populateAllFigPages(graph)
        expect(secondPage(graph)).toEqual(expected)

        // The app's document: a worker holds the session, and the pages it has not loaded yet.
        const reader = openReaderSession(bytes, 'first-page')
        const held = deserializeSceneGraph(serializeSceneGraph(reader.graph))
        registerReaderRecovery(held, bytes, structuredClone(reader.checkpoint()))
        await editButton(held, edit)
        const saved = new Uint8Array(await exportFigFile(held)).buffer
        expect(secondPage(await parseFigFile(saved, { populate: 'all' }))).toEqual(expected)
      })
    }
  }
})
