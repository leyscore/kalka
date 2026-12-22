import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core'
import { initCodec } from '@kalka/core/kiwi'
import { getInstanceOverride, SceneGraph } from '@kalka/scene-graph'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

import { named, reopen } from './reopen'

beforeAll(initCodec)

const paint = (r: number, g: number, b: number) => ({
  type: 'SOLID' as const,
  color: { r, g, b, a: 1 },
  opacity: 1,
  visible: true
})
const [BLACK, BLUE, RED] = [paint(0, 0, 0), paint(0, 0, 1), paint(1, 0, 0)]

/** A component with a label, and the API a script would edit its copies with. */
function button() {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const component = api.createComponent()
  component.name = 'Button'
  const label = api.createText()
  label.characters = 'Label'
  label.fills = [BLACK]
  component.appendChild(label)
  const copy = (name: string) => {
    const instance = component.createInstance()
    instance.name = name
    return instance
  }
  return { graph, component, label, copy }
}

const labelOf = (graph: SceneGraph, copy: string) => graph.getChildren(named(graph, copy).id)[0]

test.each(['Buy', ''])('a copy whose text is %j keeps it while the others follow', async (text) => {
  const { graph, component, label, copy } = button()
  const [edited, plain] = [copy('Edited'), copy('Plain')]
  edited.children[0].characters = text
  const { instanceOverrides } = named(graph, 'Edited')
  expect(
    getInstanceOverride(instanceOverrides, edited.id, edited.children[0].id, 'text')
  ).toBeTrue()

  label.characters = 'Order'
  graph.syncInstances(component.id)

  for (const document of [graph, await reopen(graph)]) {
    expect(labelOf(document, 'Edited').text).toBe(text)
    expect(labelOf(document, plain.name).text).toBe('Order')
  }
})

test('a copy recolored twice, with a save in between, has the last color', async () => {
  const { graph, copy } = button()
  copy('Copy').children[0].fills = [BLUE]
  const once = await reopen(graph)
  expect(labelOf(once, 'Copy').fills).toMatchObject([{ color: BLUE.color }])
  expect(labelOf(once, 'Button').fills).toMatchObject([{ color: BLACK.color }])

  const opened = new FigmaAPI(once).getNodeById(labelOf(once, 'Copy').id)
  if (!opened) throw new Error('No label')
  opened.fills = [RED]

  expect(labelOf(await reopen(once), 'Copy').fills).toMatchObject([{ color: RED.color }])
})

test('a copy whose layers are not loaded yet is saved with them, and stays unloaded', async () => {
  const { graph, component, copy } = button()
  copy('Shortened').children[0].characters = 'Lab'
  const { id: pageId } = graph.addPage('Second')
  const unloaded = graph.createNode('INSTANCE', pageId, {
    name: 'Unloaded',
    componentId: component.id
  })

  const reopened = await reopen(graph)

  expect(unloaded.childIds).toEqual([])
  expect(labelOf(graph, 'Shortened').text).toBe('Lab')
  expect(labelOf(reopened, 'Unloaded').text).toBe('Label')
  expect(labelOf(reopened, 'Shortened').text).toBe('Lab')
})

test('a save works on layers of its own, and shares the pictures', () => {
  const { graph, component } = button()
  const picture = Uint8Array.of(1, 2, 3)
  graph.images.set('picture', picture)

  const working = cloneSceneGraphForFigExport(graph)
  working.setNodeFieldsRaw(component.id, { childIds: ['made while saving'] })

  expect(graph.getNode(component.id)?.childIds).toHaveLength(1)
  expect(working.images.get('picture')).toBe(picture)
})
