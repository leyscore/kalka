import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import { named, reopen } from './reopen'

const wrapping: Partial<SceneNode> = { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', height: 200 }
const apart: Partial<SceneNode> = { counterAxisAlignContent: 'SPACE_BETWEEN' }

/** A text box that keeps its size, by the name the plugin API gives one that cuts its text. */
const fixedBox: Partial<SceneNode> = { text: 'Cut', textAutoResize: 'TRUNCATE' }

test('a wrapping row keeps its lines spread apart, and lets go of it, in a .fig file', async () => {
  const editor = createEditor()
  const page = editor.state.currentPageId
  editor.graph.createNode('FRAME', page, { name: 'Spread', ...wrapping, ...apart })
  editor.graph.createNode('FRAME', page, { name: 'Together', ...wrapping })
  const component = editor.graph.createNode('COMPONENT', page, { name: 'Card' })
  editor.graph.createNode('FRAME', component.id, { ...wrapping, ...apart })
  editor.graph.createInstance(component.id, page, { name: 'Copy' })

  const once = await reopen(editor.graph)
  const alignment = (graph: typeof once, name: string) => named(graph, name).counterAxisAlignContent
  const inCopy = (graph: typeof once) =>
    graph.getNode(named(graph, 'Copy').childIds[0])?.counterAxisAlignContent
  expect(alignment(once, 'Spread')).toBe('SPACE_BETWEEN')
  expect(alignment(once, 'Together')).toBe('AUTO')
  expect(inCopy(once)).toBe('SPACE_BETWEEN')

  const untouched = await reopen(once)
  expect(alignment(untouched, 'Spread')).toBe('SPACE_BETWEEN')
  expect(inCopy(untouched)).toBe('SPACE_BETWEEN')

  const edited = createEditor({ graph: once })
  edited.updateNodeWithUndo(named(once, 'Spread').id, { counterAxisAlignContent: 'AUTO' })
  edited.updateNodeWithUndo(named(once, 'Together').id, apart)
  const twice = await reopen(once)
  expect(alignment(twice, 'Spread')).toBe('AUTO')
  expect(alignment(twice, 'Together')).toBe('SPACE_BETWEEN')
})

test('a document with a text that cuts what does not fit can be saved as .fig', async () => {
  const editor = createEditor()
  const page = editor.state.currentPageId
  const component = editor.graph.createNode('COMPONENT', page, { name: 'Card' })
  editor.graph.createNode('TEXT', component.id, { text: 'Hug', textAutoResize: 'HEIGHT' })
  const instance = editor.graph.createInstance(component.id, page, { name: 'Copy' })
  editor.updateNodeWithUndo(instance?.childIds[0] ?? '', { textAutoResize: 'TRUNCATE' })
  editor.graph.createNode('TEXT', page, { name: 'Box', width: 40, height: 20, ...fixedBox })

  const graph = await reopen(editor.graph)
  expect(named(graph, 'Box')).toMatchObject({ textAutoResize: 'NONE', width: 40, height: 20 })
  expect(graph.getNode(named(graph, 'Copy').childIds[0])?.textAutoResize).toBe('NONE')
})
