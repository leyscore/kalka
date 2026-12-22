import { afterEach, describe, expect, test } from 'bun:test'

import { writeKalkaArchive, writeKalkaFolder } from '@kalka/core/io/formats/kalka'
import { SceneGraph } from '@kalka/scene-graph'

import { writeKalkaFolderFiles } from '@/app/document/io/kalka-folder'
import type { EditorStore } from '@/app/editor/session'

import { documentsPerTest } from '#tests/helpers/editor/stores'
import { repoPath } from '#tests/helpers/paths'
import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const openDocument = documentsPerTest()
afterEach(async () => {
  await clearTauriMocks()
})

/** A document as another app, or a restored version, left it on disk. */
function documentOnDisk() {
  const graph = new SceneGraph()
  graph.createNode('FRAME', graph.getPages()[0].id, { name: 'From disk', width: 320, height: 200 })
  return graph
}

function layerNames(store: EditorStore): string[] {
  return [...store.graph.getAllNodes()].map((node) => node.name)
}

describe('reading a document again from where it is saved', () => {
  test('reads a Kalka folder as the folder it is, such as after restoring a version', async () => {
    await memoryFileSystem()
    await writeKalkaFolderFiles('/work/doc', await writeKalkaFolder(documentOnDisk()))
    const store = openDocument()
    store.setDocumentSource({ fileName: 'doc.kalka', format: 'kalka', path: '/work/doc' })

    await store.reloadFromDisk()
    expect(layerNames(store)).toContain('From disk')
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('reads a .kalka file as a Kalka archive', async () => {
    const files = await memoryFileSystem()
    files.set('/work/doc.kalka', await writeKalkaArchive(documentOnDisk()))
    const store = openDocument()
    store.setDocumentSource({ fileName: 'doc.kalka', format: 'kalka', path: '/work/doc.kalka' })

    await store.reloadFromDisk()
    expect(layerNames(store)).toContain('From disk')
  })

  test('reads a .fig file as Figma wrote it', async () => {
    const files = await memoryFileSystem()
    files.set('/work/doc.fig', await Bun.file(repoPath('tests/fixtures/circle-text.fig')).bytes())
    const store = openDocument()
    store.setDocumentSource({ fileName: 'doc.fig', format: 'fig', path: '/work/doc.fig' })
    const before = layerNames(store)

    await store.reloadFromDisk()
    expect(layerNames(store).length).toBeGreaterThan(before.length)
    expect(store.graph.getPages().map(({ name }) => name)).toEqual(['Page 1'])
  })
})
