import { expect, spyOn, test } from 'bun:test'

import { exportFigFile } from '@kalka/core/io/formats/fig'
import { SceneGraph } from '@kalka/scene-graph'

import { readKalkaSnapshot, writeSnapshotFile } from '@/app/document/recovery/snapshot-file'

function documentWithText(): SceneGraph {
  const graph = new SceneGraph()
  graph.createNode('TEXT', graph.getPages()[0].id, { name: 'Title', text: 'Work of the night' })
  return graph
}

test('keeps a draft as a .kalka when its .fig cannot be written', async () => {
  const warned = spyOn(console, 'warn').mockImplementation(() => undefined)
  const bytes = await writeSnapshotFile(documentWithText(), () =>
    Promise.reject(new Error('Cannot encode this document'))
  )
  const restored = await readKalkaSnapshot(bytes)

  expect(warned).toHaveBeenCalledTimes(1)
  warned.mockRestore()
  expect([...(restored?.getAllNodes() ?? [])].map((node) => node.text)).toContain(
    'Work of the night'
  )
})

test('leaves a .fig snapshot to the .fig reader', async () => {
  const graph = documentWithText()
  const bytes = await writeSnapshotFile(graph, () => exportFigFile(graph))

  expect(await readKalkaSnapshot(bytes)).toBeNull()
  expect(await readKalkaSnapshot(new Uint8Array([1, 2, 3]))).toBeNull()
})
