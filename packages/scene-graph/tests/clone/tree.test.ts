import { expect, test } from 'bun:test'

import type { SceneNode } from '@kalka/scene-graph'

import { expectDefined } from '../helpers/assert'
import { at, box, component, frame, stage, type Stage } from '../helpers/stage'

const copyOf = ({ graph, page }: Stage, id: string) =>
  expectDefined(graph.cloneTree(id, page), 'the copy')

/** Has a layer come from a `.fig` file, where it had this id. */
function importedAs({ graph }: Stage, { id, source }: SceneNode, guid: string) {
  graph.updateNode(id, {
    source: {
      ...source,
      format: 'fig',
      id: guid,
      orderKey: '!',
      fig: { ...source.fig, rawSize: { x: 100, y: 50 }, rawNodeFields: { opacity: 1 } }
    }
  })
}

test('a copy looks the same but is not the layer that the file has, nor are those in it', () => {
  const s = stage(frame('Frame', at(0, 0, 200, 100), box('Box', at(5, 5, 50))))
  importedAs(s, s.layer('Frame'), '1:42')
  importedAs(s, s.layer('Box'), '1:43')

  const first = copyOf(s, s.id('Frame'))
  for (const copy of [first, copyOf(s, first.id)]) {
    const layers = [copy, ...s.graph.getChildren(copy.id)]
    expect(layers).toMatchObject([
      { name: 'Frame', width: 200, height: 100, fills: s.layer('Frame').fills },
      { name: 'Box', x: 5, width: 50 }
    ])
    for (const { source } of layers)
      expect(source).toMatchObject({ format: 'fig', id: null, orderKey: null })
  }
  expect(s.layer('Frame').source.id).toBe('1:42')
})

test('clearing what a copy keeps of the file leaves the original with it', () => {
  const s = stage(box('Box'))
  importedAs(s, s.layer('Box'), '1:42')
  const { id, source } = copyOf(s, s.id('Box'))
  const { fig } = s.layer('Box').source
  expect(source.fig).toEqual(fig)
  expect(source.fig.rawSize).not.toBe(fig.rawSize)

  s.graph.setNodeFieldsRaw(id, {
    source: { ...source, fig: { ...source.fig, rawNodeFields: {}, rawSize: null } }
  })
  expect(fig).toMatchObject({ rawSize: { x: 100, y: 50 }, rawNodeFields: { opacity: 1 } })
})

test('a copied instance follows the copy of its component if that was copied too', () => {
  const s = stage(frame('Holder', {}, component('Button', {}, box('Fill'))))
  const button = s.id('Button')
  const instance = expectDefined(s.graph.createInstance(button, s.id('Holder')), 'instance')

  const [copiedButton, copiedInstance] = s.graph.getChildren(copyOf(s, s.id('Holder')).id)
  expect(copiedButton.type).toBe('COMPONENT')
  expect(copiedInstance.componentId).toBe(copiedButton.id)
  expect(instance.componentId).toBe(button)
  expect(copyOf(s, instance.id).componentId).toBe(button)
})
