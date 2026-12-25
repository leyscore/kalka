import { expect, test } from 'bun:test'

import { add } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'
import { emptyBehaviour, readBehaviour, SceneGraph } from '@kalka/scene-graph'

import { settleFontDigestMap } from '#core/kiwi/fig/node-change/font/digests'
import { fontManager } from '#core/text/fonts'

import { named, reopen } from '../roundtrip/reopen'

// People go on editing while a file is saved. It has the document as it is once fonts are ready.
test('a font first used while others load is among those of the file', async () => {
  const font = await fontManager.fetchBundledFont('/Inter-Regular.ttf')
  if (!font) throw new Error('Inter does not come with the app')
  for (const style of ['Regular', 'Bold']) fontManager.markLoaded('Inter', style, font)
  const graph = new SceneGraph()
  const write = (text: string, fontWeight: number) =>
    add(graph, 'TEXT', text, { text, fontFamily: 'Inter', fontWeight })

  write('Body', 400)
  const digests = settleFontDigestMap(graph)
  write('Heading', 700)
  expect([...(await digests).keys()].toSorted()).toEqual(['Inter|Bold', 'Inter|Regular'])
})

test('saving writes nothing on the layers of the document', async () => {
  const editor = createEditor()
  const { graph } = editor
  const values = ['No', 'Yes']
  const toggle = add(graph, 'COMPONENT_SET', 'Toggle', {
    componentPropertyDefinitions: [
      { id: 'on', name: 'On', type: 'VARIANT', defaultValue: 'No', variantOptions: values }
    ]
  })
  for (const On of values)
    add(graph, 'COMPONENT', `On=${On}`, { componentPropertyValues: { On } }, toggle)
  const booleans = { checked: { propertyId: 'on', on: 'Yes', off: 'No' } }
  editor.setBehaviour(toggle.id, { ...emptyBehaviour('switch'), booleans })
  // The records of these have fields that Kalka works out when it saves.
  add(graph, 'RECTANGLE', 'Exported', { exportSettings: [{ format: 'png', scale: 2 }] })
  add(graph, 'TEXT', 'On a path', {
    text: 'Curved',
    textPathBox: { x: 0, y: 0, width: 40, height: 20 }
  })
  const layers = () => structuredClone([...graph.nodeEntries()])

  const before = layers()
  const reopened = await reopen(graph)
  expect(layers()).toEqual(before)

  // The property has another id in the file, and the behaviour there goes by it.
  const saved = named(reopened, 'Toggle')
  const [{ id }] = saved.componentPropertyDefinitions
  expect(id).not.toBe('on')
  expect(readBehaviour(saved)?.booleans.checked.propertyId).toBe(id)
})
