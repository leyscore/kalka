import { expect, test } from 'bun:test'

import { SceneGraph, type Fill } from '@kalka/scene-graph'

import { replacePicture, selectedPicture } from '@/app/editor/retouch/picture'
import { createEditorStore } from '@/app/editor/session'

import { imagePaint } from '#tests/helpers/editor/paint'

const NEW = new Uint8Array([1, 2, 3])

function documentWith(fills: Fill[]) {
  const store = createEditorStore(new SceneGraph())
  const page = store.state.currentPageId
  const { id } = store.graph.createNode('ELLIPSE', page, { name: 'Lamp', fills })
  store.graph.images.set('lamp', new Uint8Array([9]))
  store.select([id])
  return { store, id, fills: () => store.graph.getNode(id)?.fills }
}

test('the image on top is the one retouched, when the document holds it', () => {
  const shade = { ...imagePaint('shade', 'FILL'), visible: false }
  const { store, id } = documentWith([imagePaint('wall', 'FILL'), imagePaint('lamp', 'FIT'), shade])
  expect(selectedPicture(store)).toEqual({ id, name: 'Lamp', fill: 1, hash: 'lamp' })
  store.state.viewOnly = true
  expect(selectedPicture(store)).toBeNull()
  store.state.viewOnly = false
  store.graph.updateNode(id, { locked: true })
  expect(selectedPicture(store)).toBeNull()
  store.graph.updateNode(id, { locked: false, fills: [imagePaint('missing', 'FILL')] })
  expect(selectedPicture(store)).toBeNull()
})

test('the new image takes the place of the other, with its settings, in one step', () => {
  const lamp = { ...imagePaint('lamp', 'TILE'), scale: 0.5, opacity: 0.8 }
  const { store, fills } = documentWith([imagePaint('wall', 'FILL'), lamp])
  const picture = selectedPicture(store)
  if (!picture) throw new Error('No picture is selected')
  replacePicture(store, picture, NEW, { label: 'Enlarge', change: () => ({ scale: 0.25 }) })
  const [wall, changed] = fills() ?? []
  expect(wall?.imageHash).toBe('wall')
  expect(changed).toEqual({ ...lamp, imageHash: changed?.imageHash, scale: 0.25 })
  expect(store.graph.images.get(changed?.imageHash ?? '')).toEqual(NEW)
  store.undoAction()
  expect(fills()?.[1]).toEqual(lamp)
})

test('an image replaced meanwhile is left as it is', () => {
  const { store, id, fills } = documentWith([imagePaint('lamp', 'FILL')])
  const picture = selectedPicture(store)
  if (!picture) throw new Error('No picture is selected')
  store.graph.updateNode(id, { fills: [imagePaint('sofa', 'FILL')] })
  expect(() => replacePicture(store, picture, NEW, { label: 'Erase' })).toThrow('changed')
  expect(fills()?.[0]?.imageHash).toBe('sofa')
  store.graph.deleteNode(id)
  expect(() => replacePicture(store, picture, NEW, { label: 'Erase' })).toThrow('changed')
})
