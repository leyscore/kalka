import { beforeAll, describe, expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { readFixtureBytes } from '#core-tests/helpers/fig/fixtures'
import {
  expectSaveLoadedOnlyInternalPages,
  snapshotNodes
} from '#core-tests/helpers/fig/save-contract'
import { omit } from 'es-toolkit/object'
import { unzipSync } from 'fflate'

import { exportFigFile, isZstdCompressed, parseFigFile, parseFigKiwiChunks } from '@kalka/core'
import type { SceneGraph } from '@kalka/scene-graph'

// A real document of Figma, saved by it: 2 300 layers with styles, variables and components.
const original = readFixtureBytes('gold-preview.fig')
const open = (bytes: Uint8Array, options?: Parameters<typeof parseFigFile>[1]) =>
  parseFigFile(bufferOf(bytes), options)

/** The entries of the archive, and the version, schema and content of its document. */
function unpack(bytes: Uint8Array) {
  const entries = unzipSync(bytes)
  const document = entries['canvas.fig']
  const [schema, content] = parseFigKiwiChunks(document) ?? []
  const version = new DataView(document.buffer, document.byteOffset).getUint32(8, true)
  return { entries, version, schema, content }
}

function layersOf(graph: SceneGraph) {
  return new Map(graph.nodeEntries())
}

test('a file that was only opened is saved as it was, byte for byte', async () => {
  const saved = await exportFigFile(await open(original))
  expect(saved).toEqual(original)
  expect(await exportFigFile(await open(saved))).toEqual(original)
}, 60_000)

test('the layers of a file make one tree, whose instances have their component', async () => {
  const graph = await open(original)
  const seen = new Set<string>()
  const waiting = [{ id: graph.rootId, parentId: null as string | null }]
  for (const { id, parentId } of waiting) {
    expect(seen.has(id), `${id} is in two places`).toBe(false)
    seen.add(id)
    const node = graph.getNode(id)
    if (parentId) expect(node?.parentId).toBe(parentId)
    for (const childId of node?.childIds ?? []) waiting.push({ id: childId, parentId: id })
  }
  expect(seen.size).toBe(graph.nodeCount)

  const instances = Array.from(graph.nodesOfType('INSTANCE'))
  expect(instances.length).toBeGreaterThan(0)
  for (const { componentId } of instances)
    expect(graph.getNode(componentId ?? '')?.type).toBe('COMPONENT')
}, 60_000)

describe('a file with one edit', () => {
  let saved: Uint8Array
  let edited: SceneGraph

  beforeAll(async () => {
    edited = await open(original, { populate: 'first-page' })
    const before = snapshotNodes(edited)
    const [page] = edited.getPages()
    edited.updateNode(page.id, { name: 'Edited' })
    before.set(page.id, structuredClone(page))
    saved = await exportFigFile(edited)
    // Pages that were not opened yet are not opened by a save.
    expectSaveLoadedOnlyInternalPages(edited, before)
  }, 60_000)

  test('has every layer with every field as before, but for that edit', async () => {
    const before = layersOf(await open(original))
    const after = layersOf(await open(saved))
    expect(Array.from(after.keys())).toEqual(Array.from(before.keys()))
    const page = edited.getPages()[0]
    for (const [id, node] of before) {
      const now = after.get(id)
      if (id === page.id) {
        expect(now?.name).toBe('Edited')
        expect(now && omit(now, ['name'])).toEqual(omit(node, ['name']))
      } else expect(now).toEqual(node)
    }
  }, 60_000)

  test('has the version, the schema and the images of the original', () => {
    const before = unpack(original)
    const after = unpack(saved)
    expect(after.version).toBe(before.version)
    expect(after.schema).toEqual(before.schema)
    expect(after.content).not.toEqual(before.content)
    expect(after.content && isZstdCompressed(after.content)).toBe(true)
    // Figma has an entry for the folder of images too.
    const files = Object.keys(before.entries).filter((name) => !name.endsWith('/'))
    expect(Object.keys(after.entries).sort()).toEqual(files.sort())
    const images = files.filter((name) => name.startsWith('images/'))
    expect(images).toHaveLength(3)
    for (const image of images) expect(after.entries[image]).toEqual(before.entries[image])
  })
})
